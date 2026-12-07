/* Effets sans condition du SRD 5.2.1 sur les jets de d20, la vitesse et l'initiative : états, épuisement, aptitudes de
   classe et d'espèce, armure. On n'applique que ce que le SRD décrit sans condition ; ce qui dépend de la situation
   (source de la peur en vue, cible autre que l'agrippeur, attaquant à 1,5 m…) est renvoyé en `hints`, pour l'affichage.
   Module pur : la fiche passée est déjà normalisée (voir character.js). */
import { conditionInfo } from '../i18n-terms.js';
import { classStats, getSpecies } from './classes.js';
import { worn, training, armorSpeedPenalty } from './items.js';
import { collect } from './bonuses.js';
import { roll } from './dice.js';

const classLevel = (s, id) => (s.classes || []).filter((e) => e.id === id).reduce((t, e) => t + e.level, 0);
const subLevel = (s, id, sub) => (s.classes || []).filter((e) => e.id === id && e.subclass === sub).reduce((t, e) => t + e.level, 0);
const has = (s, id) => (s.conditions || []).some((c) => c.id === id);
/** Vrai si un état « Incapable d'agir » (Incapacitated, ou un état qui l'inclut) est actif (SRD p. 184). */
export const incapacitated = (s) => (s.conditions || []).some((c) => conditionInfo(c.id)?.incap);
/** Effet d'aptitude en cours (Rage, Innate Sorcery…) : sheet.effects[].feature. */
export const hasEffect = (s, feature) => (s.effects || []).some((e) => e.feature === feature);

const R = (id, en, fr, page) => ({ id, en, fr, page });
/** Niveau d'épuisement d'une fiche aux règles de 2014 (version classique, 2.10) : effets par palier (désavantage, vitesse), pas de −2 par niveau ; 0 sinon. */
export const exhaustion2014 = (s) => (s?.rules && s.ruleset && s.ruleset !== 'srd52' ? Number(s.exhaustion) || 0 : 0);
const EX14 = (n) => R('exhaustion', `Exhaustion ${n} (2014 rules)`, `Épuisement ${n} (règles 2014)`, null);
const COND = (id) => { const c = conditionInfo(id); return R(id, c.en, c.fr, { blinded: 177, poisoned: 186, prone: 186, restrained: 187, paralyzed: 186, petrified: 186, stunned: 189, unconscious: 191, invisible: 184, incapacitated: 184 }[id] || 177); };
const SPEED0 = ['grappled', 'restrained', 'paralyzed', 'petrified', 'unconscious'];
const AUTOFAIL_STR_DEX = ['paralyzed', 'petrified', 'stunned', 'unconscious'];

/**
 * Avantage, désavantage et autres effets sans condition d'un jet de d20 (D20 Test, SRD p. 7-8).
 * spec : { kind: 'attack'|'check'|'save'|'death'|'init', ability?, skill?, proficient? (test de compétence ou d'outil
 *   maîtrisé), weapon? (attaque dérivée : { ability, heavyDis, unarmed }), adv?, dis? (demandés par le joueur),
 *   surprised? (Surprise, p. 13) }.
 * Renvoie { adv, dis, cancelled, advWhy, disWhy, autoFail, failWhy, minD20, floor, luck, hints, requested }.
 * Avantage et désavantage s'annulent (p. 8) : adv et dis sont alors faux et cancelled vrai.
 */
/** Faits de la fiche utiles à rollMods, calculés une fois (derive en fait une trentaine d'appels). */
export function modsContext(s) {
  const { armor, shield } = worn(s);
  const tr = training(s);
  return {
    // 2014 (revue 2.10) : un bouclier sans maîtrise compte comme une armure non maîtrisée (en 2024, il ne donne simplement pas de CA)
    incap: incapacitated(s), armor, untrained: !!(armor && tr.known && !tr.armor.has(armor.type)) || !!(s.rules && shield && tr.known && !tr.armor.has('shield')),
    champ: subLevel(s, 'fighter', 'champion'), barb: classLevel(s, 'barbarian'), rogue: classLevel(s, 'rogue'),
    raging: hasEffect(s, 'rage'), large: hasEffect(s, 'large-form'), sp: getSpecies(s.species), conds: new Set((s.conditions || []).map((c) => c.id)),
    // Dodge (p. 181, Patient Defense) : perdu sous Incapable d'agir ou à vitesse 0
    dodging: hasEffect(s, 'dodge') && !incapacitated(s) && speedInfo(s).value > 0,
    ex14: exhaustion2014(s), // 2.10 (T4) : épuisement des règles de 2014 (fiche d'une version classique)
  };
}
export function rollMods(s, spec = {}, cx = modsContext(s)) {
  const kind = spec.kind || 'd20';
  const ab = spec.ability || (kind === 'init' ? 'dex' : null);
  const advWhy = [], disWhy = [], failWhy = [], hints = [];
  let minD20 = null, floor = null;
  const physical = ab === 'str' || ab === 'dex';
  const { incap, armor, untrained, champ, barb, raging, sp } = cx;
  const has = (_, id) => cx.conds.has(id);
  if (kind === 'attack') {
    for (const id of ['poisoned', 'prone', 'restrained', 'blinded']) if (has(s, id)) disWhy.push(COND(id));
    if (has(s, 'grappled')) hints.push(R('grappled', 'Disadvantage against targets other than the grappler', 'Désavantage contre une autre cible que l’agrippeur', 182));
    if (has(s, 'frightened')) hints.push(R('frightened', 'Disadvantage while the source of fear is in sight', 'Désavantage si la source de la peur est en vue', 182));
    if (has(s, 'invisible')) hints.push(R('invisible', 'Advantage unless the target can see you', 'Avantage, sauf si la cible peut te voir', 184));
    if (spec.weapon?.heavyDis) disWhy.push(R('heavy', 'Heavy weapon', 'Arme lourde', 89));
    if (untrained && ['str', 'dex'].includes(spec.weapon?.ability || ab)) disWhy.push(R('armor-untrained', 'Armor without training', 'Armure sans formation', 92));
  }
  // 2014 : épuisement 1 = désavantage aux tests de caractéristique (l'initiative en est un), 3 = aux attaques et sauvegardes
  if (cx.ex14 >= 1 && (kind === 'check' || kind === 'init')) disWhy.push(EX14(cx.ex14));
  if (cx.ex14 >= 3 && (kind === 'attack' || kind === 'save' || kind === 'death')) disWhy.push(EX14(cx.ex14)); // le jet contre la mort est une sauvegarde
  if (kind === 'check' || kind === 'init') {
    if (has(s, 'poisoned')) disWhy.push(COND('poisoned'));
    if (has(s, 'frightened')) hints.push(R('frightened', 'Disadvantage while the source of fear is in sight', 'Désavantage si la source de la peur est en vue', 182));
    if (untrained && physical) disWhy.push(R('armor-untrained', 'Armor without training', 'Armure sans formation', 92));
  }
  if (kind === 'check') {
    if (spec.skill === 'stealth' && armor?.stealth) disWhy.push(R('armor-stealth', 'Armor (Stealth)', 'Armure (Discrétion)', 92));
    if (champ >= 3 && spec.skill === 'athletics') advWhy.push(R('remarkable-athlete', 'Remarkable Athlete', 'Athlète accompli', 49));
    if (raging && ab === 'str') advWhy.push(R('rage', 'Rage', 'Rage', 29));
    if (cx.large && ab === 'str') advWhy.push(R('large-form', 'Large Form', 'Forme de géant', 86));
    if (cx.rogue >= 7 && spec.proficient) minD20 = 10;
    if (barb >= 18 && ab === 'str') floor = s.abilities?.str ?? null;
  }
  if (kind === 'init') {
    if (has(s, 'invisible')) advWhy.push(R('invisible', 'Invisible', 'Invisible', 184));
    if (incap) disWhy.push(R('incapacitated', 'Incapacitated', 'Incapable d’agir', 184));
    if (barb >= 7) advWhy.push(R('feral-instinct', 'Feral Instinct', 'Instinct sauvage', 29));
    if (champ >= 3) advWhy.push(R('remarkable-athlete', 'Remarkable Athlete', 'Athlète accompli', 49));
    if (spec.surprised) disWhy.push(R('surprised', 'Surprised', 'Surpris', 13));
  }
  if (kind === 'save') {
    if (ab === 'dex' && has(s, 'restrained')) disWhy.push(COND('restrained'));
    if (physical) for (const id of AUTOFAIL_STR_DEX) if (has(s, id)) failWhy.push(COND(id));
    if (sp?.id === 'gnome' && ['int', 'wis', 'cha'].includes(ab)) advWhy.push(R('gnomish-cunning', 'Gnomish Cunning', 'Ruse gnome', 85));
    if (barb >= 2 && ab === 'dex' && !incap) advWhy.push(R('danger-sense', 'Danger Sense', 'Sens du danger', 29));
    if (cx.dodging && ab === 'dex') advWhy.push(R('dodge', 'Dodge', 'Esquive', 181));
    if (raging && ab === 'str') advWhy.push(R('rage', 'Rage', 'Rage', 29));
    if (untrained && physical) disWhy.push(R('armor-untrained', 'Armor without training', 'Armure sans formation', 92));
    if (barb >= 18 && ab === 'str') floor = s.abilities?.str ?? null;
    if (sp?.resist?.length) hints.push(R('species-resist', 'Advantage on saves against some conditions (species)', 'Avantage aux sauvegardes contre certains états (espèce)', 84));
  }
  if (kind === 'death') {
    if (champ >= 18) advWhy.push(R('survivor', 'Survivor', 'Survivant', 49));
  }
  const requested = { adv: !!spec.adv, dis: !!spec.dis };
  let adv = requested.adv || advWhy.length > 0, dis = requested.dis || disWhy.length > 0;
  const cancelled = adv && dis;
  if (cancelled) adv = dis = false;
  return { adv, dis, cancelled, advWhy, disWhy, autoFail: failWhy.length > 0, failWhy, minD20, floor, luck: !!sp?.luck, hints, requested };
}

/**
 * Libellé du jet (B-19) : « Advantage (Invisible) », « Disadvantage (Poisoned) »,
 * « Advantage + Disadvantage (Poisoned) → cancel out » (en français : termes « anglais (français) »).
 */
export function modsLabel(m, lang = 'fr') {
  const en = lang === 'en';
  // en français, termes de jeu « anglais (français) » (réglage par défaut des joueurs), sans parenthèses imbriquées
  const nm = (w) => (en ? w.en : w.en && w.fr && w.en !== w.fr ? `${w.en} (${w.fr})` : w.fr || w.en);
  const names = (list) => list.map(nm).join(', ');
  const A = en ? 'Advantage' : 'Advantage (Avantage)', D = en ? 'Disadvantage' : 'Disadvantage (Désavantage)';
  const side = (word, req, why) => {
    if (en) { const all = [...(req ? ['requested'] : []), ...why.map((w) => w.en)]; return all.length ? `${word} (${all.join(', ')})` : word; }
    return `${word}${req ? ' demandé' : ''}${why.length ? `${req ? ',' : ''} ${req ? '' : ': '}${names(why)}`.replace(/^ : /, ' : ') : ''}`;
  };
  const out = [];
  if (m.autoFail) out.push(en ? `Automatic failure (${names(m.failWhy)})` : `Échec automatique : ${names(m.failWhy)}`);
  if (m.cancelled) out.push(`${side(A, m.requested?.adv, m.advWhy || [])} + ${side(D, m.requested?.dis, m.disWhy || [])} → ${en ? 'cancel out' : 's’annulent'}`);
  else if (m.adv && (m.advWhy || []).length) out.push(side(A, false, m.advWhy));
  else if (m.dis && (m.disWhy || []).length) out.push(side(D, false, m.disWhy));
  return out.join(' · ');
}

/**
 * Vitesse détaillée : { value, parts, zero: [états], speeds: {climb, swim, fly…}, notes }.
 * SRD 5.2.1 : Unarmored Movement (moine, p. 51), Fast Movement (barbare 5, p. 29), Roving (rôdeur 6, p. 59 : +10 ft,
 * escalade et nage = vitesse), Second-Story Work (Voleur 3, p. 64 : escalade = vitesse), armure lourde sans la Force
 * requise (−10 ft, p. 92), bonus sourcés, épuisement (−5 ft par niveau, p. 181), états à vitesse 0 qui « ne peut pas
 * augmenter » (Grappled p. 182, Restrained p. 187, Paralyzed et Petrified p. 186, Unconscious p. 191).
 */
export function speedInfo(s, o = {}) {
  const parts = [];
  const sp = getSpecies(s.species);
  const P = (en, fr, value, kind, extra = {}) => parts.push({ en, fr, value, kind, ...extra });
  P(sp ? sp.en : 'Base speed', sp ? sp.fr : 'Vitesse de base', s.speed, 'base');
  const { armor, shield } = worn(s);
  const monk = classLevel(s, 'monk'), barb = classLevel(s, 'barbarian'), ranger = classLevel(s, 'ranger');
  if (monk && !armor && !shield) { const v = classStats('monk', monk).unarmoredMovement || 0; if (v) P('Unarmored Movement', 'Déplacement sans armure', v, 'class'); }
  if (barb >= 5 && armor?.type !== 'heavy') P('Fast Movement', 'Déplacement rapide', 10, 'class');
  if (ranger >= 6 && armor?.type !== 'heavy') P('Roving', 'Arpenteur', 10, 'class');
  const pen = armorSpeedPenalty(s, armor);
  if (pen) P(`Heavy armor (Strength ${pen.need})`, `Armure lourde (Force ${pen.need})`, -pen.penalty, 'armor');
  for (const b of collect(s, 'speed', { level: o.level }).parts) P(b.en, b.fr, b.value, 'bonus', { source: b.source });
  // Large Form (Goliath 5, p. 86) : « your Speed increases by 10 feet » pendant la transformation
  if (hasEffect(s, 'large-form')) P('Large Form', 'Forme de géant', 10, 'species');
  const ex14 = exhaustion2014(s);
  const exh = ex14 ? 0 : s.exhaustion || 0;
  if (exh) P(`Exhaustion ${exh}`, `Épuisement ${exh}`, -5 * exh, 'exhaustion');
  // 2014 : épuisement 2 = vitesse divisée par deux, 5 = vitesse 0 (2.10, fiche d'une version classique)
  const cut14 = (v) => (ex14 >= 5 ? 0 : ex14 >= 2 ? Math.floor(v / 2) : v);
  if (ex14 >= 2) { const v0 = Math.max(0, parts.reduce((t, p) => t + p.value, 0)); P(`Exhaustion ${ex14} (2014 rules)`, `Épuisement ${ex14} (règles 2014)`, cut14(v0) - v0, 'exhaustion'); }
  const zero = SPEED0.filter((id) => has(s, id));
  let value = Math.max(0, parts.reduce((t, p) => t + p.value, 0));
  const speeds = Object.fromEntries(Object.entries(s.speeds || {}).map(([k, v]) => [k, cut14(Math.max(0, (Number(v) || 0) - 5 * exh))]));
  if (ranger >= 6) { speeds.climb = Math.max(speeds.climb || 0, value); speeds.swim = Math.max(speeds.swim || 0, value); }
  if (subLevel(s, 'rogue', 'thief') >= 3) speeds.climb = Math.max(speeds.climb || 0, value);
  if (zero.length) { value = 0; for (const k of Object.keys(speeds)) speeds[k] = 0; }
  return { value, parts, zero, speeds };
}

/**
 * Initiative (test de Dextérité, p. 13) : { bonus (sans épuisement), total (avec épuisement), adv, dis, why, score, parts }.
 * Alert : + bonus de maîtrise (p. 87) ; ancien initBonus et bonus sourcés « init » ; score = 10 + total, ±5 si avantage ou
 * désavantage (p. 184, « Initiative »).
 */
export function initiativeInfo(s, o) {
  const parts = [{ en: 'Dexterity', fr: 'Dextérité', value: o.mods.dex, kind: 'ability' }];
  if ((s.feats || []).includes('alert')) parts.push({ en: 'Alert', fr: 'Alert (Vigilant)', value: o.pb, kind: 'feat' });
  for (const b of collect(s, 'init').parts) parts.push({ ...b, kind: 'bonus' });
  const bonus = parts.reduce((t, p) => t + p.value, 0);
  const m = rollMods(s, { kind: 'init', surprised: o.surprised });
  const malus = exhaustion2014(s) ? 0 : 2 * (s.exhaustion || 0); // 2014 : désavantage (rollMods) au lieu du −2 par niveau
  const total = bonus - malus;
  return { bonus, total, malus, adv: m.adv, dis: m.dis, cancelled: m.cancelled, advWhy: m.advWhy, disWhy: m.disWhy, score: 10 + total + (m.adv ? 5 : m.dis ? -5 : 0), parts };
}

/**
 * Jet de d20 d'une fiche, avec dés physiques possibles (SRD 5.2.1 « D20 Tests », p. 7-8).
 * d : valeurs dérivées (derive). spec : { kind: 'attack'|'check'|'save'|'death'|'init', ability?, skill?, tool? (index),
 *   attack? (index ou id dans d.attacks), adv?, dis?, surprised? }.
 * opts : { given: [n] | [n1, n2] (d20 naturels lus sur la table), rng, lang, now }.
 * Renvoie { expr, bonus, total, nat, adv, dis, autoFail, crit (attaque seulement), nat20, nat1, success?, offers,
 *   label, mods } ; offers peut contenir 'luck-reroll' (Halfling Luck : relance proposée, jamais imposée).
 */
export function d20Test(s, d, spec = {}, opts = {}) {
  const kind = spec.kind || 'check';
  let bonus = 0, ability = spec.ability || null, proficient = false, weapon = null, critOn = 20;
  if (kind === 'attack') {
    weapon = typeof spec.attack === 'number' ? d.attacks[spec.attack] : d.attacks.find((w) => w.id === spec.attack) || null;
    if (!weapon) throw new Error('attack not found');
    bonus = weapon.hit; ability = weapon.abilityUsed || null; critOn = weapon.critOn || 20;
  } else if (kind === 'init') { bonus = d.initiative.bonus; ability = 'dex'; } else if (kind === 'death') bonus = d.deathSave.bonus;
  else if (kind === 'save') bonus = d.saves[ability].bonus;
  else if (spec.skill) { const k = d.skills[spec.skill]; bonus = k.bonus; ability = k.ab; proficient = k.prof > 0; } else if (spec.tool !== undefined) { const k = d.tools[spec.tool]; bonus = k.bonus; ability = k.ability || k.ab || 'dex'; proficient = Number(k.prof) > 0; } else bonus = d.mods[ability];
  const m = rollMods(s, { ...spec, kind, ability, proficient, weapon: weapon ? { ability: weapon.abilityUsed, heavyDis: weapon.heavyDis } : null });
  const total0 = bonus - (d.d20malus || 0);
  const expr = `1d20${total0 >= 0 ? '+' : ''}${total0}`;
  const lang = opts.lang === 'en' ? 'en' : 'fr';
  const r = roll(expr, { adv: m.adv, dis: m.dis, luck: m.luck, critOn, kind: kind === 'init' ? 'init' : kind, given: opts.given, rng: opts.rng, lang, now: opts.now, minD20: m.minD20, floor: m.floor });
  let success;
  if (kind === 'death') {
    const nat20 = r.nat === 20 || (m.advWhy.some((w) => w.id === 'survivor') && r.nat >= 18);
    success = r.nat === 1 ? 'nat1' : nat20 ? 'nat20' : r.total >= 10 ? 'success' : 'failure';
  }
  if (m.autoFail) success = false;
  return { expr, bonus: total0, total: r.total, nat: r.nat, detail: r.detail, notes: r.notes, adv: m.adv, dis: m.dis, autoFail: m.autoFail, crit: kind === 'attack' && r.crit, nat20: r.nat20, nat1: r.nat1,
    ...(success !== undefined ? { success } : {}), offers: r.offers || [], label: modsLabel(m, lang), mods: m };
}
