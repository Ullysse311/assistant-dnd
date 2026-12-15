/* Attaques dérivées (SRD 5.2.1) : armes de la fiche (sheet.weapons, saisies en 1.x), armes du sac équipées (objets v2),
   frappe à mains nues pour tous, Arts martiaux du moine, options d'attaque (Savage Attacker, Sneak Attack, frappe bonus).
   Module pur ; la fiche est déjà normalisée. */
import { signAscii } from './util.js';
import { ABILITIES } from '../i18n-terms.js';
import { classStats, getClass } from './classes.js';
import { srdWeapon, parseProps, versatileDie, worn, training, weaponProficient } from './items.js';
import { collect } from './bonuses.js';
import { hasEffect } from './effects.js';

const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const int = (v, d = 0) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.trunc(Number(v)) : d);
const classLevel = (s, id) => (s.classes || []).filter((e) => e.id === id).reduce((t, e) => t + e.level, 0);
const faces = (die) => Number(/d(\d+)/i.exec(String(die || ''))?.[1] || 0);
const UNARMED = /unarmed strike|mains? nues?/i;

/** Arme unifiée (fiche 1.x ou objet du sac) : catégorie, mêlée/distance, propriétés, dé à deux mains… */
function unify(w, src) {
  const known = srdWeapon(w.srd) || srdWeapon(w.nameEn) || srdWeapon(w.name);
  const propIds = parseProps(w.props && (Array.isArray(w.props) ? w.props.length : String(w.props).trim()) ? w.props : known?.props || []);
  if (w.ranged === true && !propIds.includes('ammunition') && !propIds.includes('thrown') && !known) propIds.push('ammunition');
  const props = propIds;
  const kind = w.kind || (known ? known.kind : props.includes('ammunition') || (w.ranged === true && !props.includes('thrown')) ? 'ranged' : 'melee');
  const die = String(w.die || known?.die || '1d4');
  return {
    ...w, src, srdId: known?.id || null, propIds, kind, category: w.category || known?.category || known?.cat || null,
    martialArtsDie: /^ma$/i.test(die), die: /^ma$/i.test(die) ? null : die,
    dieVersatile: w.dieVersatile || w.versatile || w.deux || versatileDie(w.props) || (props.includes('versatile') ? known?.versatile : null) || null,
    dmgType: w.dmgType || w.type || known?.type || '', range: w.range || w.portee || known?.range || '', mastery: w.mastery ?? known?.mastery ?? '',
  };
}
/** Arme de moine (SRD p. 50) : arme courante de corps à corps, ou arme de guerre de corps à corps Légère. */
const isMonkWeapon = (w) => w.monk === true || (w.kind === 'melee' && (w.category === 'simple' || (w.category === 'martial' && w.propIds.includes('light'))));

/**
 * Attaques de la fiche. ctx : { mods, pb, level, d20malus }. Renvoie { attacks, unarmed, options, critOn, attacksPerAction, warnings }.
 * Chaque attaque : { id, name, nameEn, en, fr, hit, dmg, dmgVersatile?, abilityUsed, dmgType, props, kind, thrown, range, mastery,
 *   critOn, heavyDis, gwf, martialArts, unarmed, source: 'weapon'|'item'|'unarmed', itemId?, options: [ids], parts }.
 */
export function buildAttacks(s, ctx) {
  const md = ctx.mods, pb = ctx.pb;
  const warnings = [];
  const classic = !!s.rules; // fiche d'une version de 2014 (seules ces fiches gardent un instantané de règles après normalize)
  const monk = classLevel(s, 'monk');
  const { armor, shield } = worn(s);
  const maActive = monk > 0 && !armor && !shield; // « you aren't wearing armor or wielding a Shield »
  const maDie = monk ? `1d${classStats('monk', monk).martialArts}` : null;
  const champ = (s.classes || []).filter((e) => e.id === 'fighter' && e.subclass === 'champion').reduce((t, e) => t + e.level, 0);
  const critOn = champ >= 15 ? 18 : champ >= 3 ? 19 : 20; // Improved / Superior Critical (p. 49)
  const tr = training(s);
  const feats = new Set(s.feats || []);
  const raging = hasEffect(s, 'rage');
  const rageDmg = raging ? classStats('barbarian', classLevel(s, 'barbarian')).rageDamage || 0 : 0;
  const sneak = classLevel(s, 'rogue') ? classStats('rogue', classLevel(s, 'rogue')).sneakAttack : 0;
  // Weapon Mastery (Barbarian p. 29, Fighter p. 48, Paladin p. 54, Ranger p. 58, Rogue p. 62) : les types d'armes choisis
  // sont dans sheet.masteries ({ Shortsword: 'Vex' }) ; sans choix enregistré, on ne sait pas (null)
  const wm = ['barbarian', 'fighter', 'paladin', 'ranger', 'rogue'].some((id) => classLevel(s, id));
  const chosen = Object.keys(s.masteries || {}).map((k) => k.toLowerCase());

  const make = (w0) => {
    const w = w0;
    const ranged = w.kind === 'ranged';
    const thrown = w.propIds.includes('thrown');
    const finesse = w.propIds.includes('finesse') || w.ability === 'finesse';
    const monkOk = maActive && (w.unarmed || isMonkWeapon(w));
    // caractéristique (p. 7 « Attack Roll Abilities ») : distance = Dex ; Finesse = meilleure des deux ;
    // Arts martiaux (p. 50) : Dex permise ; une caractéristique saisie autre que For est respectée.
    let ab = ABS.includes(w.ability) ? w.ability : null;
    if (ranged && (!ab || ab === 'str')) ab = 'dex';
    if (!ab) ab = 'str';
    if (finesse || monkOk) {
      const opts = [ab, 'str', 'dex'];
      if (monkOk || finesse) ab = opts.reduce((x, y) => (md[y] > md[x] ? y : x), ab === 'str' || ab === 'dex' ? ab : 'str');
    }
    const m = md[ab];
    // maîtrise : saisie (prof: false/true) ; sinon catégorie connue + classes (C11) ; sinon on suppose la maîtrise (1.x)
    let prof = w.prof === false ? false : w.prof === true ? true : null;
    if (w.unarmed) prof = true; // « Your bonus to the roll equals your Strength modifier plus your Proficiency Bonus » (p. 190)
    if (prof === null) {
      const p = w.src === 'item' ? weaponProficient(s, w, tr) : null;
      prof = p === null ? true : p;
      if (w.src !== 'item' && w.category && weaponProficient(s, w, tr) === false) warnings.push({ code: 'weapon-proficiency', id: w.id, en: `${w.nameEn || w.name}: no proficiency with this weapon according to your classes (check with the GM).`, fr: `${w.name || w.nameEn} : pas de maîtrise de cette arme d’après tes classes (vois avec le MJ).` });
    }
    const atkB = collect(s, 'attack', { weaponItemId: w.itemId || null });
    const dmgB = collect(s, 'damage', { weaponItemId: w.itemId || null });
    const magic = int(w.bonus) + int(w.magic);
    const archery = ranged && feats.has('archery') ? 2 : 0; // Archery (p. 88) : armes à distance
    const hit = m + (prof ? pb : 0) + magic + archery + atkB.total;
    // dé : Arts martiaux à la place d'un dé plus petit (p. 50) ; « ma » des fiches de Mass Baf' HQ
    let die = w.die, versatile = w.dieVersatile;
    if (w.unarmed) die = monkOk ? maDie : null;
    else if (w.martialArtsDie) die = monkOk ? maDie : '1d4';
    else if (monkOk && faces(maDie) > faces(die) && /^1d\d+$/i.test(die)) die = maDie;
    // 4.3.1 : le dé de l'arme remplacé par celui des Arts martiaux, pour le dire sur la fiche (« 1d8 au lieu de 1d4 »)
    const maInstead = !w.unarmed && monkOk && die === maDie && w.die && w.die !== maDie ? w.die : null;
    if (monkOk && versatile && faces(maDie) > faces(versatile)) versatile = maDie;
    // modificateur aux dégâts : propriété Light de l'attaque supplémentaire (addMod false) sauf s'il est négatif,
    // ou Two-Weapon Fighting (p. 88) qui permet de l'ajouter (sans contrepartie : appliqué)
    const twf = w.addMod === false && feats.has('two-weapon-fighting');
    const dm = (w.addMod !== false || m < 0 || twf) ? m : 0;
    const rage = rageDmg && ab === 'str' && !ranged ? rageDmg : 0; // Rage Damage : attaque utilisant la Force (p. 29)
    const flat = dm + magic + dmgB.total + rage;
    const extra = dmgB.dice.length ? '+' + dmgB.dice.join('+') : '';
    let dmg;
    if (die) dmg = `${die}${flat ? signAscii(flat) : ''}${extra}`;
    else dmg = `${Math.max(0, 1 + flat)}${extra}`; // frappe à mains nues : 1 + modificateur de Force (p. 190)
    const dmgVersatile = versatile && !w.unarmed ? `${versatile}${flat ? signAscii(flat) : ''}${extra}` : null;
    // Light (p. 89) : attaque supplémentaire en action bonus avec une autre arme Light, sans le modificateur (sauf négatif
    // ou Two-Weapon Fighting) ; Nick (p. 90) la fait entrer dans l'action Attack
    const light = !w.unarmed && w.propIds.includes('light') && w.addMod !== false;
    const flatOff = ((m < 0 || feats.has('two-weapon-fighting')) ? m : 0) + magic + dmgB.total + rage;
    const dmgOffhand = light && die ? `${die}${flatOff ? signAscii(flatOff) : ''}${extra}` : null;
    const heavy = w.propIds.includes('heavy');
    // Heavy (p. 89) : désavantage sous 13 de Force (mêlée) ou de Dextérité (distance) ; fiche de 2014 (revue 2.10) : créature
    // Petite (« Small creatures have disadvantage on attack rolls with heavy weapons », règles du SRD 5.1)
    const heavyDis = heavy && (classic ? /^(small|tiny)/i.test(String(s.size || '')) : (ranged ? s.abilities.dex : s.abilities.str) < 13);
    const gwf = feats.has('great-weapon-fighting') && !ranged && (w.propIds.includes('two-handed') || w.propIds.includes('versatile')); // p. 88
    // Great Weapon Fighting (p. 88) : un 1 ou un 2 sur un dé de dégâts compte pour 3 quand l'arme est tenue à deux mains :
    // toujours pour Two-Handed, seulement les dégâts à deux mains (dmgVersatile) pour Versatile. À passer à roll({ minDie })
    const gwfMin = gwf && w.propIds.includes('two-handed') ? 3 : null;
    const gwfMinVersatile = gwf && dmgVersatile ? 3 : null;
    const kindName = (w.srdId ? srdWeapon(w.srdId)?.en : w.nameEn || w.name || '').toLowerCase();
    const masteryActive = w.unarmed || !w.mastery ? false : !wm ? false : chosen.length ? chosen.includes(kindName) : null;
    const options = [];
    if (!w.unarmed && feats.has('savage-attacker')) options.push('savage-attacker');
    if (light) options.push('light-extra');
    if (sneak && !w.unarmed && (finesse || ranged)) options.push('sneak-attack'); // Sneak Attack : Finesse ou arme à distance (p. 62)
    if (monk && w.unarmed && maActive) options.push('martial-arts-bonus');
    // Stunning Strike (p. 51) : frappe à mains nues ou arme de moine, sans condition d'armure (audit 2.0, N14)
    if (monk >= 5 && (w.unarmed || isMonkWeapon(w))) options.push('stunning-strike');
    const abn = ABILITIES.find((x) => x.id === ab);
    const parts = [{ en: abn.en, fr: abn.fr, value: m }, ...(prof ? [{ en: 'Proficiency', fr: 'Maîtrise', value: pb }] : []),
      ...(magic ? [{ en: 'Magic', fr: 'Magique', value: magic }] : []), ...(archery ? [{ en: 'Archery', fr: 'Archery (Archerie)', value: 2 }] : []), ...atkB.parts];
    return {
      ...w0, hit, dmg, ...(dmgVersatile ? { dmgVersatile } : {}), ...(dmgOffhand ? { dmgOffhand } : {}), abilityUsed: ab, dmgType: w.dmgType, ...(w.type === undefined ? { type: w.dmgType } : {}),
      ranged, thrown, range: w.range, mastery: w.mastery, masteryActive, critOn, heavyDis, gwf, ...(gwfMin ? { minDie: gwfMin } : {}), ...(gwfMinVersatile ? { minDieVersatile: gwfMinVersatile } : {}), martialArts: monkOk, ...(maInstead ? { martialArtsFor: maInstead } : {}), options, parts,
      ...(rage ? { rageDamage: rage } : {}), ...(dmgB.parts.length ? { dmgParts: dmgB.parts } : {}),
      en: w.nameEn || w.name || '', fr: w.name || w.nameEn || '',
    };
  };

  const list = [];
  let unarmedDone = false;
  for (const raw of s.weapons || []) {
    const isUnarmed = raw.id === 'unarmed' || UNARMED.test(`${raw.name || ''} ${raw.nameEn || ''}`);
    const w = unify(raw, 'weapon');
    if (isUnarmed) { w.unarmed = true; w.kind = 'melee'; w.propIds = []; unarmedDone = true; }
    list.push(make(w));
  }
  const linked = new Set((s.weapons || []).map((w) => w.itemId).filter(Boolean));
  for (const it of s.inventory || []) {
    if (!it.weapon || !it.equipped || it.qty < 1 || linked.has(it.id)) continue;
    const w = unify({ ...it.weapon, id: it.id, itemId: it.id, name: it.name, nameEn: it.nameEn, prof: it.weapon.prof }, 'item');
    list.push(make(w));
  }
  let unarmed = null;
  // toute créature a une frappe à mains nues (p. 190) ; pas sur un suivi léger (fiche sans classe : caractéristiques inconnues)
  if (!unarmedDone && (s.classes || []).length) {
    const w = { id: 'unarmed', name: 'Frappe à mains nues', nameEn: 'Unarmed Strike', src: 'unarmed', unarmed: true, kind: 'melee', propIds: [], props: '', dmgType: 'Bludgeoning', range: '', mastery: '', addMod: true };
    unarmed = { ...make(w), source: 'unarmed', auto: true };
    list.push(unarmed);
  } else unarmed = list.find((a) => a.unarmed) || null;
  for (const a of list) a.source = a.source || a.src;
  // Grapple / Shove de la frappe à mains nues : DD 8 + For + maîtrise ; Dex permise pour le moine (p. 50, p. 190)
  const grabAb = maActive && md.dex > md.str ? 'dex' : 'str';
  // fiche de 2014 : la lutte est un test de Force (Athlétisme) en opposition, sans DD (revue 2.10)
  const grapple = classic ? null : { dc: 8 + md[grabAb] + pb, ability: grabAb };
  const options = [];
  if (feats.has('savage-attacker')) options.push({ id: 'savage-attacker', en: 'Savage Attacker', fr: 'Savage Attacker (Sauvagerie martiale)', once: 'turn', page: 87, desc: { en: 'Once per turn when you hit with a weapon: roll its damage dice twice and use either roll.', fr: 'Une fois par tour, quand tu touches avec une arme : lance deux fois ses dés de dégâts et garde l’un des deux jets.' } });
  if (sneak) options.push({ id: 'sneak-attack', en: 'Sneak Attack', fr: 'Sneak Attack (Attaque sournoise)', dice: `${sneak}d6`, once: 'turn', page: 62, desc: { en: 'Once per turn, Finesse or Ranged weapon, with Advantage or an ally next to the target (and no Disadvantage).', fr: 'Une fois par tour, arme de finesse ou à distance, avec l’avantage ou un allié à côté de la cible (et sans désavantage).' } });
  if (monk && maActive) options.push({ id: 'martial-arts-bonus', en: 'Martial Arts: Bonus Unarmed Strike', fr: 'Martial Arts (Arts martiaux) : frappe à mains nues en action bonus', action: 'bonus', page: 50 });
  if (rageDmg) options.push({ id: 'rage', en: 'Rage Damage', fr: 'Rage Damage (dégâts de Rage)', value: rageDmg, page: 29 });
  // Extra Attack (p. 29, 48, 51, 55, 59) : 2 attaques au niveau 5 ; le guerrier 3 au niveau 11 et 4 au niveau 20 ; ne se cumulent pas (p. 25)
  let attacksPerAction = 1;
  const fighter = classLevel(s, 'fighter');
  if (fighter) attacksPerAction = classStats('fighter', fighter).attacks || 1;
  for (const id of ['barbarian', 'monk', 'paladin', 'ranger']) if (classLevel(s, id) >= 5) attacksPerAction = Math.max(attacksPerAction, 2);
  // 2.10 (T4) : classe classique : attaques lues dans son « Extra Attack » ({ niveau: nombre })
  for (const e of s.classes || []) {
    const at = getClass(e.id)?.classic ? getClass(e.id).attacks : null;
    for (const [lv, n] of Object.entries(at || {})) if (e.level >= Number(lv)) attacksPerAction = Math.max(attacksPerAction, Number(n) || 1);
  }
  return { attacks: list, unarmed, grapple, options, critOn, attacksPerAction, warnings };
}
