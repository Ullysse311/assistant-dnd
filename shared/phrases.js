/* Phrases « à dire » à la table (idée R13 du carnet de Rémy, généralisée à tous les personnages).
   Module pur (navigateur et Node), sans DOM ni réseau.

   - commonPhrases(opts) : le socle commun, valable pour tout le monde (initiative, actions du SRD, repos…).
   - sheetPhrases(sheet, opts) : les phrases tirées de la fiche d'UN personnage, chiffres compris, calculées depuis
     derive() du moteur (attaques, DD, ressources restantes, aptitudes de classe, traits d'espèce, dons).
   - myFeatures(sheet, opts) : « Mes aptitudes » : aptitudes de classe et de sous-classe acquises, traits d'espèce, dons,
     avec leur type d'action (action bonus, réaction, Magie) et leur coût en ressource.
   - phrasesFor(sheet, opts) : les trois à la fois.

   Phrase : { id, cat, sit: { fr, en }, en, fr, cost?: { fr, en }, src: 'common' | 'sheet' }
     en  : la phrase à dire, en anglais (la table joue en anglais ; [crochets] = à compléter)
     fr  : sa traduction française ; les termes de jeu suivent opts.termsStyle ('bilingual' par défaut :
           « Cunning Action (Ruse) » ; 'french' : « Ruse » ; 'english' : « Cunning Action »).
   Règle d'or : rien n'est inventé. Chaque phrase chiffrée reprend un calcul du moteur ou une valeur écrite telle quelle
   dans le SRD 5.2.1 (texte vérifié). Ce qui dépend d'une condition est dit comme une question ou une possibilité.

   Tolérance : derive() peut s'enrichir (chantier B1 : attaques tirées de l'équipement, frappe à mains nues, bonus
   sourcés, détail des calculs). Les champs lus ici le sont tous de façon défensive : hit | toHit, dmg | damage,
   damageType | dmgType | type, dc | saveDc ; une valeur absente supprime la phrase au lieu de la fausser.
   opts.srd : le contenu de web/data/srd-classes.json (aptitudes, dons, traits d'espèce), facultatif. */
import { derive, classStats, CLASSES } from './rules/index.js';
import { ABILITIES, SKILLS, findDamageType } from './i18n-terms.js';

// ------------------------------------------------------------ outils
const n0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
/** Signe ASCII lisible par la synthèse vocale (« +7 », « -1 »). */
const sgn = (v) => (v >= 0 ? `+${v}` : `-${Math.abs(v)}`);
/** Pieds → mètres (5 ft = 1,5 m). */
const m = (ft) => `${String(Math.round(ft * 0.3 * 10) / 10).replace('.', ',')} m`;
const ftFr = (ft) => `${ft} ft (${m(ft)})`;
const nrm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (s) => nrm(s).replace(/\s+/g, '-');
/** Terme de jeu en texte, selon le style du joueur (comme termText côté client). */
export function termWith(style = 'bilingual') {
  return (en, fr) => {
    const E = String(en ?? '').trim(), F = String(fr ?? '').trim().replace(/'/g, '’'); // apostrophe typographique (J-24)
    if (!F || F.toLowerCase() === E.toLowerCase()) return E || F;
    if (!E) return F;
    if (style === 'english') return E;
    if (style === 'french') return F;
    return `${E} (${F})`;
  };
}
/** Noms français des aptitudes, traits et dons d'après les données SRD (prioritaires sur les noms écrits ici). */
const frCache = new WeakMap();
function frNames(srd) {
  if (!srd || typeof srd !== 'object') return new Map();
  if (frCache.has(srd)) return frCache.get(srd);
  const out = new Map();
  const put = (n, fr) => { if (n && fr && !out.has(String(n).toLowerCase())) out.set(String(n).toLowerCase(), fr); };
  for (const c of srd.classes || []) for (const f of c.f || []) put(f.n, f.fr);
  for (const c of srd.subclasses || []) for (const f of c.f || []) put(f.n, f.fr);
  for (const sp of srd.species || []) for (const t of sp.tr || []) put(t.n, t.fr);
  for (const f of srd.feats || []) put(f.n, f.fr);
  frCache.set(srd, out);
  return out;
}
/** Terme selon le style, avec le nom français des données SRD s'il existe. */
const termFor = (style, srd) => { const T = termWith(style), FR = frNames(srd); return (en, fr) => T(en, FR.get(String(en).toLowerCase()) || fr); };
const ab = (id) => ABILITIES.find((a) => a.id === id) || { en: id, fr: id };
/** « de Force », « d’Intelligence » (élision devant une voyelle). */
const de = (w) => (/^[aeiouyéèêh]/i.test(String(w)) ? `d’${w}` : `de ${w}`);
/** @type {(id: string) => { id?: string, en: string, fr: string, ab?: string }} */
const sk = (id) => SKILLS.find((s) => s.id === id) || { en: id, fr: id };
const clsLevel = (d, id) => (d?.classes || []).filter((c) => c.id === id).reduce((t, c) => t + (Number(c.level) || 0), 0);
const hasFeat = (sheet, id) => (Array.isArray(sheet?.feats) ? sheet.feats : []).some((f) => slug(typeof f === 'string' ? f : f?.id || f?.name) === id);
const res = (d, id) => (d?.resources || []).find((r) => r.id === id) || null;
const left = (r) => (r ? Math.max(0, (Number(r.max) || 0) - (Number(r.used) || 0)) : 0);

/** Fabrique de phrases. */
function P(id, cat, sit, en, fr, extra = {}) {
  return { id, cat, sit: { fr: sit[0], en: sit[1] }, en, fr, ...extra };
}

// ------------------------------------------------------------ socle commun
/** Catégories, dans l'ordre d'affichage. */
export const PHRASE_CATS = Object.freeze(['combat', 'attack', 'action', 'bonus', 'reaction', 'magic', 'trait', 'check', 'rest', 'table']);

/** Socle commun : valable pour tout personnage (SRD 5.2.1, aucune valeur propre à une fiche). */
export function commonPhrases({ termsStyle = 'bilingual' } = {}) {
  const T = termWith(termsStyle);
  const adv = T('Advantage', 'avantage'), dis = T('Disadvantage', 'désavantage');
  const out = [
    P('c-init', 'combat', ['Début du combat', 'Start of combat'], 'Rolling initiative… [total].', 'Je lance l’initiative… [total].'),
    P('c-attack', 'attack', ['Attaquer', 'Attack'], 'I attack [the goblin] with my [weapon]… [total] to hit.', 'J’attaque [le gobelin] avec mon [arme]… [total] pour toucher.'),
    P('c-damage', 'attack', ['Annoncer les dégâts', 'Call the damage'], 'That’s [14] [Piercing] damage.', '[14] dégâts [perforants].'),
    P('c-crit', 'attack', ['20 naturel', 'Natural 20'], 'Natural 20: critical hit! I roll the damage dice twice.', '20 naturel : coup critique ! Je lance deux fois les dés de dégâts.'),
    P('c-nat1', 'attack', ['1 naturel à l’attaque', 'Natural 1 on an attack'], 'Natural 1: that attack misses.', '1 naturel : l’attaque rate.'),
    P('c-dash', 'action', [T('Dash', 'Pointe'), 'Dash'], 'I take the Dash action: I can move my Speed again this turn.', `Je fais l’action ${T('Dash', 'Pointe')} : je peux me déplacer encore de ma vitesse ce tour.`),
    P('c-disengage', 'action', [T('Disengage', 'Désengagement'), 'Disengage'], 'I Disengage, then I move away.', `${T('Disengage', 'Désengagement')}, puis je m’éloigne : mon déplacement ne provoque pas d’${T('Opportunity Attack', 'attaque d’opportunité')} ce tour.`),
    P('c-dodge', 'action', [T('Dodge', 'Esquive'), 'Dodge'], 'I take the Dodge action: until my next turn, attackers I can see have Disadvantage against me, and I have Advantage on Dexterity saves.',
      `Je fais l’action ${T('Dodge', 'Esquive')} : jusqu’à mon prochain tour, les attaquants que je vois ont le ${dis} contre moi, et j’ai l’${adv} aux sauvegardes de Dextérité.`),
    // Help (p. 182-183) : aider un test exige une maîtrise de compétence ou d'outil ; aider une attaque, un ennemi à 5 ft
    P('c-help', 'action', [T('Help', 'Soutien'), 'Help'], 'I take the Help action: with my [skill or tool] proficiency, [name] gets Advantage on their next check with it.', `Je fais l’action ${T('Help', 'Soutien')} : grâce à ma maîtrise de [compétence ou outil], [nom] a l’${adv} à son prochain test avec.`),
    P('c-help-attack', 'action', [`${T('Help', 'Soutien')} : attaque`, 'Help: attack'], 'I take the Help action: I distract [the enemy] within 5 feet of me, so [name]’s next attack against it has Advantage.', `Je fais l’action ${T('Help', 'Soutien')} : je distrais [l’ennemi] à 5 ft (1,5 m) de moi, la prochaine attaque de [nom] contre lui a l’${adv}.`),
    P('c-hide', 'action', [T('Hide', 'Furtivité'), 'Hide'], 'I try to Hide: Dexterity (Stealth) check… [total].', `${T('Hide', 'Furtivité')} : j’essaie de me cacher, test de Dextérité, ${T('Stealth', 'Discrétion')}… [total].`),
    P('c-ready', 'action', [T('Ready', 'Intention'), 'Ready'], 'I Ready an action: when [it comes through the door], I [attack it].', `${T('Ready', 'Intention')} : je me tiens prêt ; quand [il passe la porte], je [l’attaque].`),
    P('c-search', 'action', [T('Search', 'Observation'), 'Search'], 'I Search [the room]: Wisdom (Perception) check… [total].', `${T('Search', 'Observation')} : je fouille [la pièce], test de Sagesse, ${T('Perception', 'Perception')}… [total].`),
    P('c-study', 'action', [T('Study', 'Étude'), 'Study'], 'I Study [the runes]: Intelligence (Investigation) check… [total].', `${T('Study', 'Étude')} : j’étudie [les runes], test d’Intelligence, ${T('Investigation', 'Investigation')}… [total].`),
    P('c-influence', 'action', [T('Influence', 'Influence'), 'Influence'], 'I try to convince [him]: Charisma (Persuasion) check… [total].', `${T('Influence', 'Influence')} : j’essaie de [le] convaincre, test de Charisme, ${T('Persuasion', 'Persuasion')}… [total].`),
    P('c-utilize', 'action', [T('Utilize', 'Utilisation'), 'Utilize'], 'I use [the lever].', `${T('Utilize', 'Utilisation')} : j’utilise [le levier].`),
    P('c-magic', 'magic', [T('Magic', 'Magie'), 'Magic'], 'I cast [the spell] at [the target].', `Action ${T('Magic', 'Magie')} : je lance [le sort] sur [la cible].`),
    P('c-grapple', 'attack', [T('Grapple', 'Empoigner'), 'Grapple'], 'Unarmed Strike: I try to Grapple [it].', `${T('Unarmed Strike', 'Frappe à mains nues')} : j’essaie de [l’]${T('Grapple', 'empoigner')}.`),
    P('c-shove', 'attack', [T('Shove', 'Pousser'), 'Shove'], 'Unarmed Strike: I try to Shove [it], 5 feet away or Prone.', `${T('Unarmed Strike', 'Frappe à mains nues')} : j’essaie de [le] ${T('Shove', 'pousser')}, à 5 ft (1,5 m) ou ${T('Prone', 'à terre')}.`),
    P('c-opportunity', 'reaction', [T('Opportunity Attack', 'Attaque d’opportunité'), 'Opportunity Attack'], 'It’s leaving my reach: Opportunity Attack!', `Il quitte mon allonge : ${T('Opportunity Attack', 'attaque d’opportunité')} !`),
    P('c-potion', 'bonus', [T('Potion of Healing', 'Potion de guérison'), 'Potion of Healing'], 'Bonus Action: I drink a Potion of Healing, 2d4 + 2 Hit Points.', `${T('Bonus Action', 'Action bonus')} : je bois une ${T('Potion of Healing', 'potion de guérison')}, 2d4 + 2 PV.`),
    P('c-inspiration', 'check', [T('Heroic Inspiration', 'Inspiration héroïque'), 'Heroic Inspiration'], 'I use my Heroic Inspiration to reroll that.', `J’utilise mon ${T('Heroic Inspiration', 'Inspiration héroïque')} pour relancer.`),
    P('c-check', 'check', ['Demander un test', 'Ask for a check'], 'Can I make a [Perception] check?', 'Je peux faire un test de [Perception] ?'),
    P('c-death', 'combat', ['Jet contre la mort', 'Death saving throw'], 'Death saving throw… [total].', `${T('Death Saving Throw', 'Jet de sauvegarde contre la mort')}… [total].`),
    P('c-ask', 'table', ['Demander une précision', 'Ask the GM'], 'How far away is it? Can I see it? Is an ally within 5 feet of it?', 'À quelle distance ? Je le vois ? Un allié est à 5 ft (1,5 m) de lui ?'),
    P('c-see', 'table', ['Explorer', 'Explore'], 'What do I see?', 'Qu’est-ce que je vois ?'),
    P('c-end', 'combat', ['Fin de tour', 'End of turn'], 'That’s my turn.', 'J’ai fini mon tour.'),
    P('c-short', 'rest', [T('Short Rest', 'Repos court'), 'Short Rest'], 'Can we take a Short Rest?', `On peut faire un ${T('Short Rest', 'repos court')} ?`),
    P('c-long', 'rest', [T('Long Rest', 'Repos long'), 'Long Rest'], 'Can we take a Long Rest?', `On peut faire un ${T('Long Rest', 'repos long')} ?`),
  ];
  return out.map((p) => ({ ...p, src: 'common' }));
}

// ------------------------------------------------------------ fiche : lecture tolérante de derive()
/** Attaque lisible (champs actuels du moteur et ceux que B1 ajoutera). */
function readAttack(a) {
  const hit = n0(a?.hit ?? a?.toHit ?? a?.attack);
  const dmg = String(a?.dmg ?? a?.damage ?? '').trim();
  const en = String(a?.en || a?.nameEn || a?.name || '').trim();
  const fr = String(a?.fr || a?.name || a?.nameEn || '').trim();
  const typeRaw = a?.damageType ?? a?.dmgType ?? a?.dtype ?? (typeof a?.type === 'string' ? a.type : '');
  const dt = typeRaw ? findDamageType(String(typeRaw)) : null;
  const dc = n0(a?.dc ?? a?.saveDc);
  return { hit, dmg, en, fr, dt, dc, id: String(a?.id ?? slug(en || fr)) };
}
/** Expression de dégâts critiques (dés doublés, comme le moteur : « 1d8+4 » → « 2d8+4 »). */
const crit = (expr) => String(expr || '').replace(/(\d*)d(\d+)/g, (x, n, f) => `${(Number(n) || 1) * 2}d${f}`);

/**
 * Phrases tirées de la fiche d'un personnage.
 * opts : { termsStyle, derived (derive(sheet) déjà calculé), srd (srd-classes.json) }.
 */
export function sheetPhrases(sheet, opts = {}) {
  const T = termFor(opts.termsStyle, opts.srd);
  let d = opts.derived;
  if (!d) { try { d = derive(sheet || {}); } catch (e) { return []; } }
  const out = [];
  const add = (p) => out.push({ ...p, src: 'sheet' });
  const adv = T('Advantage', 'avantage');
  const ba = T('Bonus Action', 'Action bonus'), rea = T('Reaction', 'Réaction');
  const pb = n0(d.pb) ?? 2;
  const mods = d.mods || {};
  // Épuisement (p. 181) : « When you make a D20 Test, the roll is reduced by 2 times your Exhaustion level » : chaque
  // modificateur de d20 cité le retire, comme la fiche (audit 2.0, N8)
  const malus = n0(d.d20malus) || 0;

  // ---- combat
  const ini = d.initiative && typeof d.initiative === 'object' ? d.initiative : null;
  const init = ini ? n0(ini.total) : (() => { const b = n0(d.init?.total ?? d.init?.bonus ?? d.init); return b === null ? null : b - malus; })();
  const iniAdv = ini && ini.adv && !ini.dis ? 'adv' : ini && ini.dis && !ini.adv ? 'dis' : '';
  const iniEn = iniAdv === 'adv' ? ' with Advantage' : iniAdv === 'dis' ? ' with Disadvantage' : '';
  const iniFr = iniAdv === 'adv' ? ` avec ${T('Advantage', 'avantage')}` : iniAdv === 'dis' ? ` avec ${T('Disadvantage', 'désavantage')}` : '';
  if (init !== null) add(P('s-init', 'combat', ['Initiative', 'Initiative'], `Rolling initiative${iniEn}: [total] (d20 ${sgn(init)}).`, `Je lance l’initiative${iniFr} : [total] (d20 ${sgn(init)}).`));
  const ac = n0(d.ac?.total ?? d.ac);
  if (ac !== null) add(P('s-ac', 'combat', ['Ma CA', 'My AC'], `My Armor Class is ${ac}.`, `${T('Armor Class', 'Classe d’armure')} : ${ac}.`));
  const hp = d.hp || {};
  if (n0(hp.max)) {
    const cur = n0(hp.current) ?? n0(hp.max), mx = n0(hp.max), tmp = n0(hp.temp) || 0;
    const bl = cur > 0 && 2 * cur <= mx;
    add(P('s-hp', 'combat', ['Mes points de vie', 'My Hit Points'],
      `I’m at ${cur} of ${mx} Hit Points${tmp ? `, plus ${tmp} temporary` : ''}${bl ? ': I’m Bloodied' : ''}.`,
      `J’ai ${cur} PV sur ${mx}${tmp ? `, plus ${tmp} temporaires` : ''}${bl ? ` : je suis ${T('Bloodied', 'en péril')}` : ''}.`));
  }
  const speed = n0(d.speed?.total ?? d.speed);
  if (speed) add(P('s-dash', 'action', [T('Dash', 'Pointe'), 'Dash'], `I take the Dash action: ${speed} more feet of movement this turn.`, `Je fais l’action ${T('Dash', 'Pointe')} : ${ftFr(speed)} de déplacement en plus ce tour.`));
  const climb = n0(d.speeds?.climb);
  if (climb) add(P('s-climb', 'check', ['Escalader', 'Climb'], `I climb: I have a Climb Speed of ${climb} feet.`, `J’escalade : j’ai une vitesse d’escalade de ${ftFr(climb)}.`));

  // ---- attaques (calcul du moteur)
  const attacks = (Array.isArray(d.attacks) ? d.attacks : []).map(readAttack).filter((a) => a.hit !== null && (a.en || a.fr));
  attacks.slice(0, 8).forEach((a, i) => {
    const dmgEn = a.dmg ? ` On a hit: ${a.dmg}${a.dt ? ` ${a.dt.en}` : ''} damage.` : '';
    const dmgFr = a.dmg ? ` Si je touche : ${a.dmg} dégâts${a.dt ? ` de type ${T(a.dt.en, a.dt.fr)}` : ''}.` : '';
    add(P(`s-atk-${a.id}`, 'attack', [`Attaquer : ${T(a.en, a.fr)}`, `Attack: ${a.en || a.fr}`],
      `I attack [the target] with my ${a.en || a.fr}: [total] to hit (d20 ${sgn(a.hit - malus)}).${dmgEn}`,
      `J’attaque [la cible] : ${T(a.en, a.fr)}, [total] pour toucher (d20 ${sgn(a.hit - malus)}).${dmgFr}`));
    if (i === 0 && a.dmg && /\d*d\d+/.test(a.dmg)) {
      add(P(`s-crit-${a.id}`, 'attack', [`Coup critique : ${T(a.en, a.fr)}`, `Critical hit: ${a.en || a.fr}`],
        `Critical hit with my ${a.en || a.fr}: ${crit(a.dmg)} damage.`, `Coup critique, ${T(a.en, a.fr)} : ${crit(a.dmg)} dégâts.`));
    }
  });
  // Extra Attack (SRD 5.2.1 : guerrier 5/11/20 selon la table, barbare, moine, paladin, rôdeur au niveau 5)
  const fighterAttacks = n0(d.classStats?.fighter?.attacks) || 0;
  const extra = Math.max(fighterAttacks, ['barbarian', 'monk', 'paladin', 'ranger'].some((c) => clsLevel(d, c) >= 5) ? 2 : 0);
  if (extra >= 2) {
    const words = { 2: ['twice', 'deux fois'], 3: ['three times', 'trois fois'], 4: ['four times', 'quatre fois'] }[extra] || [`${extra} times`, `${extra} fois`];
    add(P('s-extra', 'attack', [T('Extra Attack', 'Attaque supplémentaire'), 'Extra Attack'], `I take the Attack action and attack ${words[0]}.`, `Je fais l’action ${T('Attack', 'Attaque')} et j’attaque ${words[1]}.`));
  }

  // ---- magie
  const sc = Array.isArray(d.spellcasting) ? d.spellcasting : [];
  for (const s of sc.slice(0, 2)) {
    const dc = n0(s.dc), atk = n0(s.attack);
    const a = ab(s.ability);
    const suffix = sc.length > 1 ? ` · ${s.classId}` : '';
    if (dc !== null) add(P(`s-dc-${s.classId}`, 'magic', [`DD de mes sorts${suffix}`, `My spell save DC${suffix}`], `My spell save DC is ${dc}.`, `${T('Spell save DC', 'DD de sauvegarde de mes sorts')} : ${dc}.`));
    if (atk !== null) add(P(`s-satk-${s.classId}`, 'magic', [`Attaque de sort${suffix}`, `Spell attack${suffix}`], `Spell attack: [total] to hit (d20 ${sgn(atk - malus)}).`, `${T('Spell attack', 'Attaque de sort')} : [total] pour toucher (d20 ${sgn(atk - malus)}), ${a.fr}.`));
  }
  const slots = (Array.isArray(d.slots) ? d.slots : []).filter((x) => n0(x.max) || n0(x.extra));
  const pact = d.pact && n0(d.pact.max) ? d.pact : null;
  if (slots.length || pact) {
    const en = [...slots.map((x) => `level ${x.level}: ${x.available} of ${x.max + (x.extra || 0)}`), ...(pact ? [`Pact Magic level ${pact.level}: ${pact.available} of ${pact.max}`] : [])].join(', ');
    const fr = [...slots.map((x) => `niveau ${x.level} : ${x.available} sur ${x.max + (x.extra || 0)}`), ...(pact ? [`${T('Pact Magic', 'magie de pacte')} niveau ${pact.level} : ${pact.available} sur ${pact.max}`] : [])].join(', ');
    add(P('s-slots', 'magic', ['Mes emplacements de sorts', 'My spell slots'], `Spell slots left: ${en}.`, `Emplacements de sorts restants : ${fr}.`));
    const con = n0(d.saves?.con?.bonus);
    if (con !== null) add(P('s-conc', 'magic', [T('Concentration', 'Concentration'), 'Concentration'], `I took damage while concentrating: Constitution save, [total] (d20 ${sgn(con - malus)}).`, `Je subis des dégâts en me concentrant : sauvegarde de Constitution, [total] (d20 ${sgn(con - malus)}).`));
  }
  if (d.concentration?.spell) add(P('s-conc-now', 'magic', ['Ma concentration', 'My concentration'], `I’m concentrating on ${d.concentration.spell}.`, `Je me concentre sur ${d.concentration.spell}.`));

  // ---- aptitudes de classe chiffrées (SRD 5.2.1, texte vérifié)
  classFeaturePhrases(d, { T, add, ba, rea, adv, pb, mods });
  // ---- traits d'espèce
  speciesPhrases(d, { T, add, ba, rea, adv, pb, mods });
  // ---- dons
  if (hasFeat(sheet, 'alert')) add(P('f-alert', 'combat', [T('Alert', 'Vigilant'), 'Alert'], 'Alert: I swap my Initiative with [name]’s.', `${T('Alert', 'Vigilant')} : j’échange mon initiative avec celle de [nom] (allié consentant).`));
  if (hasFeat(sheet, 'savage-attacker')) add(P('f-savage', 'attack', [T('Savage Attacker', 'Sauvagerie martiale'), 'Savage Attacker'], 'Savage Attacker: I roll the weapon’s damage dice twice and use either roll.', `${T('Savage Attacker', 'Sauvagerie martiale')} : je lance deux fois les dés de dégâts de l’arme et je garde l’un des deux jets (une fois par tour).`));

  // ---- ressources restantes (celles sans phrase dédiée)
  const said = new Set(out.map((p) => p.res).filter(Boolean));
  for (const r of Array.isArray(d.resources) ? d.resources : []) {
    if (said.has(r.id) || !n0(r.max)) continue;
    const en = r.en || r.nameEn || r.name || r.id, fr = r.fr || r.name || en;
    add(P(`r-${r.id}`, 'trait', [T(en, fr), en], `I use ${en} (${left(r)} of ${r.max} left).`, `J’utilise ${T(en, fr)} (il m’en reste ${left(r)} sur ${r.max}).`, { res: r.id }));
  }

  // ---- tests, sauvegardes, perception passive
  const saves = d.saves || {};
  const saveIds = ['str', 'dex', 'con', 'int', 'wis', 'cha'].filter((x) => saves[x] && (saves[x].prof || ['dex', 'con', 'wis'].includes(x)));
  for (const x of saveIds) {
    const b0 = n0(saves[x].bonus); if (b0 === null) continue;
    const b = b0 - malus;
    const a = ab(x);
    add(P(`s-save-${x}`, 'check', [`Sauvegarde ${de(a.fr)}`, `${a.en} saving throw`], `${a.en} saving throw: [total] (d20 ${sgn(b)}).`, `Sauvegarde ${de(a.fr)} : [total] (d20 ${sgn(b)}).`));
  }
  const skills = Object.entries(d.skills || {}).filter(([, v]) => v && v.prof).sort((a, b) => (n0(b[1].bonus) || 0) - (n0(a[1].bonus) || 0)).slice(0, 6);
  for (const [id, v] of skills) {
    const s = sk(id), a = ab(v.ab || s.ab), b = (n0(v.bonus) || 0) - malus;
    add(P(`s-skill-${id}`, 'check', [`Test : ${T(s.en, s.fr)}`, `${s.en} check`], `Can I make ${/^[AEIOU]/.test(s.en) ? 'an' : 'a'} ${s.en} check? [total] (d20 ${sgn(b)}).`, `Je peux faire un test ${de(a.fr)}, ${T(s.en, s.fr)} ? [total] (d20 ${sgn(b)}).`));
  }
  const pp = n0(d.passive?.perception);
  if (pp !== null) add(P('s-passive', 'check', ['Perception passive', 'Passive Perception'], `My Passive Perception is ${pp}.`, `${T('Passive Perception', 'Perception passive')} : ${pp}.`));

  // ---- repos : dés de vie
  const con = n0(mods.con) ?? 0;
  for (const h of (Array.isArray(d.hitDice) ? d.hitDice : []).slice(0, 2)) {
    add(P(`s-hd-${h.die}`, 'rest', [T('Hit Point Dice', 'Dés de vie'), 'Hit Point Dice'], `Short Rest: I spend a Hit Point Die, ${h.die} ${sgn(con)} (${h.available} of ${h.max} left).`, `${T('Short Rest', 'Repos court')} : je dépense un ${T('Hit Point Die', 'dé de vie')}, ${h.die} ${sgn(con)} (il m’en reste ${h.available} sur ${h.max}).`));
  }
  return out;
}

/** Aptitudes de classe chiffrées (SRD 5.2.1). */
function classFeaturePhrases(d, { T, add, ba, rea, adv, pb, mods }) {
  const cs = d.classStats || {};
  // Roublard
  const rogue = clsLevel(d, 'rogue');
  if (rogue >= 1 && cs.rogue?.sneakAttack) {
    add(P('k-sneak', 'attack', [T('Sneak Attack', 'Attaque sournoise'), 'Sneak Attack'], `Is an ally within 5 feet of it, or do I have Advantage? Then I add Sneak Attack: +${cs.rogue.sneakAttack}.`,
      `Un allié est à 5 ft (1,5 m) de la cible, ou j’ai l’${adv} ? Alors j’ajoute ${T('Sneak Attack', 'Attaque sournoise')} : +${cs.rogue.sneakAttack} (une fois par tour, arme de finesse ou à distance).`));
  }
  if (rogue >= 2) add(P('k-cunning', 'bonus', [T('Cunning Action', 'Ruse'), 'Cunning Action'], 'Bonus Action: Cunning Action, I [Dash / Disengage / Hide].', `${ba} : ${T('Cunning Action', 'Ruse')}, je [${T('Dash', 'Pointe')} / ${T('Disengage', 'Désengagement')} / ${T('Hide', 'Furtivité')}].`));
  if (rogue >= 3) add(P('k-steady', 'bonus', [T('Steady Aim', 'Visée appliquée'), 'Steady Aim'], 'I haven’t moved this turn. Bonus Action: Steady Aim, Advantage on my next attack this turn.', `Je n’ai pas bougé ce tour. ${ba} : ${T('Steady Aim', 'Visée appliquée')}, ${adv} à ma prochaine attaque du tour (ma vitesse tombe à 0).`));
  if (rogue >= 5) add(P('k-uncanny', 'reaction', [T('Uncanny Dodge', 'Esquive instinctive'), 'Uncanny Dodge'], 'Reaction: Uncanny Dodge, I halve that attack’s damage.', `${rea} : ${T('Uncanny Dodge', 'Esquive instinctive')}, je divise par deux les dégâts de cette attaque.`));
  // Moine
  const monk = clsLevel(d, 'monk');
  if (monk >= 1) {
    const die = cs.monk?.martialArts || `d${classStats('monk', monk).martialArts || 6}`;
    const dc = n0(cs.monk?.dc);
    const dex = n0(mods.dex) ?? 0;
    add(P('k-ma', 'bonus', [T('Martial Arts', 'Arts martiaux'), 'Martial Arts'], `Bonus Action: an Unarmed Strike (Martial Arts die: 1${die}).`, `${ba} : ${T('Unarmed Strike', 'Frappe à mains nues')}, dé de ${T('Martial Arts', 'Arts martiaux')} : 1${die}.`));
    if (monk >= 2) {
      const n = monk >= 10 ? ['three', 'trois'] : ['two', 'deux'];
      add(P('k-flurry', 'bonus', [T('Flurry of Blows', 'Déluge de coups'), 'Flurry of Blows'], `I spend 1 Focus Point: Flurry of Blows, ${n[0]} Unarmed Strikes as a Bonus Action.`, `Je dépense 1 ${T('Focus Point', 'Point de Credo')} : ${T('Flurry of Blows', 'Déluge de coups')}, ${n[1]} ${T('Unarmed Strikes', 'Frappes à mains nues')} en ${ba}.`, { res: 'focus', cost: { en: '1 Focus Point', fr: `1 ${T('Focus Point', 'Point de Credo')}` } }));
      add(P('k-patient', 'bonus', [T('Patient Defense', 'Patience défensive'), 'Patient Defense'], 'Bonus Action: Patient Defense, I Disengage. For 1 Focus Point, I Disengage and Dodge.', `${ba} : ${T('Patient Defense', 'Patience défensive')}, je me désengage. Pour 1 ${T('Focus Point', 'Point de Credo')} : ${T('Disengage', 'Désengagement')} et ${T('Dodge', 'Esquive')}.`, { cost: { en: '0 or 1 Focus Point', fr: `0 ou 1 ${T('Focus Point', 'Point de Credo')}` } }));
      add(P('k-step', 'bonus', [T('Step of the Wind', 'Porté par le vent'), 'Step of the Wind'], 'Bonus Action: Step of the Wind, I Dash. For 1 Focus Point, I Disengage and Dash, and my jump distance is doubled.', `${ba} : ${T('Step of the Wind', 'Porté par le vent')}, je fais ${T('Dash', 'Pointe')}. Pour 1 ${T('Focus Point', 'Point de Credo')} : ${T('Disengage', 'Désengagement')} et ${T('Dash', 'Pointe')}, et ma distance de saut est doublée.`, { cost: { en: '0 or 1 Focus Point', fr: `0 ou 1 ${T('Focus Point', 'Point de Credo')}` } }));
      add(P('k-metabolism', 'combat', [T('Uncanny Metabolism', 'Métabolisme surnaturel'), 'Uncanny Metabolism'], `I roll Initiative: Uncanny Metabolism, I regain all my Focus Points and 1${die} + ${monk} Hit Points.`, `Je lance l’initiative : ${T('Uncanny Metabolism', 'Métabolisme surnaturel')}, je récupère tous mes ${T('Focus Points', 'Points de Credo')} et 1${die} + ${monk} PV (une fois par repos long).`, { res: 'uncanny-metabolism' }));
    }
    if (monk >= 3) {
      // Deflect Energy (moine 13, p. 52) : la Déviation d'assaut vaut alors contre tout type de dégâts (audit 2.0, N24)
      const anyType = monk >= 13;
      add(P('k-deflect', 'reaction', [T('Deflect Attacks', 'Déviation d’assaut'), 'Deflect Attacks'], `Reaction: Deflect Attacks, I reduce the damage by 1d10 ${sgn(dex + monk)}.`, `${rea} : ${T('Deflect Attacks', 'Déviation d’assaut')}, je réduis les dégâts de 1d10 ${sgn(dex + monk)}${anyType ? '' : ' (contondants, perforants ou tranchants)'}.`));
      if (dc !== null) add(P('k-redirect', 'reaction', ['Renvoyer l’attaque', 'Redirect the attack'], `Down to 0: I spend 1 Focus Point to redirect it. Dexterity save, DC ${dc}, or 2${die} ${sgn(dex)} damage.`, `Dégâts réduits à 0 : je dépense 1 ${T('Focus Point', 'Point de Credo')} pour renvoyer l’attaque. Sauvegarde de Dextérité DD ${dc}, sinon 2${die} ${sgn(dex)} dégâts.`, { cost: { en: '1 Focus Point', fr: `1 ${T('Focus Point', 'Point de Credo')}` } }));
    }
    if (monk >= 4) add(P('k-slowfall', 'reaction', [T('Slow Fall', 'Chute ralentie'), 'Slow Fall'], `Reaction: Slow Fall, I reduce the falling damage by ${5 * monk}.`, `${rea} : ${T('Slow Fall', 'Chute ralentie')}, je réduis les dégâts de chute de ${5 * monk}.`));
    if (monk >= 5 && dc !== null) add(P('k-stun', 'attack', [T('Stunning Strike', 'Frappe étourdissante'), 'Stunning Strike'], `I spend 1 Focus Point: Stunning Strike! Constitution save, DC ${dc}.`, `Je dépense 1 ${T('Focus Point', 'Point de Credo')} : ${T('Stunning Strike', 'Frappe étourdissante')} ! Sauvegarde de Constitution DD ${dc}.`, { cost: { en: '1 Focus Point', fr: `1 ${T('Focus Point', 'Point de Credo')}` } }));
  }
  // Guerrier
  const fighter = clsLevel(d, 'fighter');
  if (fighter >= 1) add(P('k-secondwind', 'bonus', [T('Second Wind', 'Second souffle'), 'Second Wind'], `Bonus Action: Second Wind, I regain 1d10 + ${fighter} Hit Points.`, `${ba} : ${T('Second Wind', 'Second souffle')}, je récupère 1d10 + ${fighter} PV.`, { res: 'second-wind' }));
  if (fighter >= 2) add(P('k-surge', 'combat', [T('Action Surge', 'Fougue'), 'Action Surge'], 'Action Surge: I take one more action this turn.', `${T('Action Surge', 'Fougue')} : je fais une action de plus ce tour (pas l’action ${T('Magic', 'Magie')}).`, { res: 'action-surge' }));
  // Barbare
  const barb = clsLevel(d, 'barbarian');
  if (barb >= 1) {
    const rd = n0(cs.barbarian?.rageDamage) || 2;
    add(P('k-rage', 'bonus', [T('Rage', 'Rage'), 'Rage'], `Bonus Action: I Rage! +${rd} damage with Strength attacks, Resistance to Bludgeoning, Piercing and Slashing damage.`, `${ba} : j’entre en ${T('Rage', 'rage')} ! +${rd} aux dégâts des attaques de Force, résistance aux dégâts contondants, perforants et tranchants.`, { res: 'rage' }));
  }
  if (barb >= 2) add(P('k-reckless', 'attack', [T('Reckless Attack', 'Témérité'), 'Reckless Attack'], 'Reckless Attack: Advantage on my Strength attacks until my next turn, and attacks against me have Advantage too.', `${T('Reckless Attack', 'Témérité')} : ${adv} à mes attaques de Force jusqu’à mon prochain tour, mais les attaques contre moi ont aussi l’${adv}.`));
  // Barde
  if (clsLevel(d, 'bard') >= 1 && cs.bard?.inspirationDie) add(P('k-inspi', 'bonus', [T('Bardic Inspiration', 'Inspiration bardique'), 'Bardic Inspiration'], `Bonus Action: Bardic Inspiration for [name]: a ${cs.bard.inspirationDie} to add to a failed D20 Test.`, `${ba} : ${T('Bardic Inspiration', 'Inspiration bardique')} pour [nom] : un ${cs.bard.inspirationDie} à ajouter à un test de d20 raté.`, { res: 'bardic-inspiration' }));
  // Paladin
  const loh = res(d, 'lay-on-hands');
  if (loh) add(P('k-loh', 'bonus', [T('Lay On Hands', 'Imposition des mains'), 'Lay On Hands'], `Bonus Action: Lay On Hands on [name], up to ${left(loh)} Hit Points from my pool.`, `${ba} : ${T('Lay On Hands', 'Imposition des mains')} sur [nom], jusqu’à ${left(loh)} PV de ma réserve.`, { res: 'lay-on-hands' }));
  // Druide
  if (res(d, 'wild-shape')) add(P('k-wildshape', 'bonus', [T('Wild Shape', 'Forme sauvage'), 'Wild Shape'], `Bonus Action: Wild Shape, I turn into [a beast] (${left(res(d, 'wild-shape'))} left).`, `${ba} : ${T('Wild Shape', 'Forme sauvage')}, je me transforme en [bête] (il m’en reste ${left(res(d, 'wild-shape'))}).`, { res: 'wild-shape' }));
  void pb;
}

/** Traits d'espèce (SRD 5.2.1). */
function speciesPhrases(d, { T, add, ba, rea, adv, pb, mods }) {
  const sp = d.species?.id || '';
  if (sp === 'halfling' || d.luck) add(P('t-luck', 'check', [T('Luck', 'Chance'), 'Luck'], 'Natural 1, but Luck: I reroll the d20.', `1 naturel, mais ${T('Luck', 'Chance')} : je relance le d20 (et je garde le nouveau jet).`));
  if (sp === 'halfling') {
    add(P('t-brave', 'check', [T('Brave', 'Brave'), 'Brave'], 'Brave: I have Advantage on saves against being Frightened.', `${T('Brave', 'Brave')} : j’ai l’${adv} aux sauvegardes contre l’état ${T('Frightened', 'Effrayé')}.`));
    add(P('t-stealthy', 'action', [T('Naturally Stealthy', 'Discrétion naturelle'), 'Naturally Stealthy'], 'Naturally Stealthy: I Hide behind [my bigger ally].', `${T('Naturally Stealthy', 'Discrétion naturelle')} : je peux me cacher derrière [mon allié plus grand].`));
    add(P('t-nimble', 'action', [T('Halfling Nimbleness', 'Agilité halfeline'), 'Halfling Nimbleness'], 'Halfling Nimbleness: I move through [its] space.', `${T('Halfling Nimbleness', 'Agilité halfeline')} : je traverse l’espace de [la créature plus grande] (sans m’y arrêter).`));
  }
  if (sp === 'orc') {
    const ar = res(d, 'adrenaline-rush');
    add(P('t-adrenaline', 'bonus', [T('Adrenaline Rush', 'Poussée d’adrénaline'), 'Adrenaline Rush'], `Bonus Action: Adrenaline Rush, I Dash and gain ${pb} Temporary Hit Points.`, `${ba} : ${T('Adrenaline Rush', 'Poussée d’adrénaline')}, je fais ${T('Dash', 'Pointe')} et je gagne ${pb} PV temporaires${ar ? ` (il m’en reste ${left(ar)} sur ${ar.max})` : ''}.`, { res: 'adrenaline-rush' }));
    add(P('t-relentless', 'combat', [T('Relentless Endurance', 'Acharnement'), 'Relentless Endurance'], 'I drop to 0? Relentless Endurance: I’m at 1 Hit Point instead.', `Je tombe à 0 PV ? ${T('Relentless Endurance', 'Acharnement')} : je reste à 1 PV (une fois par repos long).`, { res: 'relentless-endurance' }));
  }
  if (sp === 'dwarf') {
    add(P('t-dwarfres', 'check', [T('Dwarven Resilience', 'Résilience naine'), 'Dwarven Resilience'], 'Dwarven Resilience: I have Advantage on saves against being Poisoned, and Resistance to Poison damage.', `${T('Dwarven Resilience', 'Résilience naine')} : ${adv} aux sauvegardes contre l’état ${T('Poisoned', 'Empoisonné')}, et résistance aux dégâts de poison.`));
    add(P('t-stonecunning', 'bonus', [T('Stonecunning', 'Connaissance de la pierre'), 'Stonecunning'], 'Bonus Action: Stonecunning, I gain Tremorsense out to 60 feet for 10 minutes.', `${ba} : ${T('Stonecunning', 'Connaissance de la pierre')}, je gagne ${T('Tremorsense', 'perception des vibrations')} à 60 ft (18 m) pendant 10 minutes (sur de la pierre).`, { res: 'stonecunning' }));
  }
  if (sp === 'elf') add(P('t-fey', 'check', [T('Fey Ancestry', 'Ascendance féerique'), 'Fey Ancestry'], 'Fey Ancestry: I have Advantage on saves against being Charmed.', `${T('Fey Ancestry', 'Ascendance féerique')} : ${adv} aux sauvegardes contre l’état ${T('Charmed', 'Charmé')}.`));
  if (sp === 'gnome') add(P('t-gnome', 'check', [T('Gnomish Cunning', 'Ruse gnome'), 'Gnomish Cunning'], 'Gnomish Cunning: I have Advantage on Intelligence, Wisdom and Charisma saves.', `${T('Gnomish Cunning', 'Ruse gnome')} : ${adv} aux sauvegardes d’Intelligence, de Sagesse et de Charisme.`));
  if (sp === 'dragonborn') {
    const lvl = n0(d.level) || 1;
    const dice = lvl >= 17 ? 4 : lvl >= 11 ? 3 : lvl >= 5 ? 2 : 1;
    const dc = 8 + (n0(mods.con) ?? 0) + pb;
    add(P('t-breath', 'attack', [T('Breath Weapon', 'Souffle'), 'Breath Weapon'], `I replace one attack with my Breath Weapon: Dexterity save, DC ${dc}, ${dice}d10 damage, half on a success.`, `Je remplace une attaque par mon ${T('Breath Weapon', 'Souffle')} : sauvegarde de Dextérité DD ${dc}, ${dice}d10 dégâts, moitié en cas de réussite.`, { res: 'breath-weapon' }));
  }
  void rea;
}

// ------------------------------------------------------------ « Mes aptitudes »
/** @type {[string, RegExp][]} */
const ACT_RE = [['reaction', /\b(take|use) (a|your) Reaction\b|\bas a Reaction\b/i], ['bonus', /\bBonus Action\b/], ['magic', /\bMagic action\b/i]];
/** Type d'action d'une aptitude d'après son texte SRD : le premier cité l'emporte. */
export function actionKind(text) {
  const s = String(text || '');
  let best = null, at = Infinity;
  for (const [k, re] of ACT_RE) { const mm = re.exec(s); if (mm && mm.index < at) { at = mm.index; best = k; } }
  return best;
}
/** Première phrase d'un texte SRD (résumé). */
export function firstSentence(text, max = 180) {
  const s = String(text || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  const i = s.search(/[.!?:•](\s|$)/);
  const one = i > 0 ? s.slice(0, i + 1).replace(/[:•]$/, '…') : s;
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).replace(/[\s,;:]+$/, '')}…`;
}
/** Aptitudes rattachées à une ressource du moteur : nom SRD normalisé → id de ressource. */
const FEATURE_RES = { 'monk s focus': 'focus', 'font of magic': 'sorcery-points', 'lay on hands': 'lay-on-hands', 'channel divinity': ['channel-divinity', 'channel-divinity-paladin'] };
function resourceFor(d, name) {
  const n = nrm(name);
  const want = FEATURE_RES[n];
  const ids = want ? (Array.isArray(want) ? want : [want]) : [];
  return (d.resources || []).find((r) => ids.includes(r.id) || nrm(r.en || r.nameEn) === n || nrm(r.name) === n) || null;
}
/** Réserves de points (l'aptitude EST la réserve) : on montre les points restants, pas « 1 utilisation ». */
const POINTS = new Set(['focus', 'sorcery-points']);
/** Coût lisible d'une ressource ({ en, fr }). */
function costOf(r, T) {
  if (!r) return null;
  const en = r.en || r.nameEn || r.name, fr = r.fr || r.name || en;
  if (r.pool) return { en: `${en} pool: ${left(r)} of ${r.max}`, fr: `Réserve ${T(en, fr)} : ${left(r)} sur ${r.max}` };
  if (POINTS.has(r.id)) return { en: `${en}: ${left(r)} of ${r.max}`, fr: `${T(en, fr)} : ${left(r)} sur ${r.max}` };
  return { en: `1 use: ${left(r)} of ${r.max} left`, fr: `1 utilisation : ${left(r)} sur ${r.max}` };
}
/** Coûts écrits dans le SRD 5.2.1 pour des aptitudes qui puisent dans une réserve de points (nom SRD → [en, fr]). */
const FEATURE_COST = {
  'stunning strike': ['1 Focus Point', ['Focus Point', 'point de Credo'], 1],
  'deflect attacks': ['Redirect: 1 Focus Point', ['Focus Point', 'point de Credo'], 1, 'Renvoi : '],
  'quivering palm': ['4 Focus Points', ['Focus Points', 'points de Credo'], 4],
};
function fixedCost(name, T) {
  const c = FEATURE_COST[nrm(name)];
  return c ? { en: c[0], fr: `${c[3] || ''}${c[2]} ${T(c[1][0], c[1][1])}` } : null;
}

/**
 * « Mes aptitudes » : [{ id, src: 'class'|'species'|'feat'|'technique', en, fr, lv?, act?: 'bonus'|'reaction'|'magic', cost?, sum?, srd?: { kind, id } }].
 * Sans opts.srd, seules les aptitudes connues du moteur (ressources, techniques du moine) sont listées.
 */
export function myFeatures(sheet, opts = {}) {
  const T = termFor(opts.termsStyle, opts.srd);
  let d = opts.derived;
  if (!d) { try { d = derive(sheet || {}); } catch (e) { return []; } }
  const srd = opts.srd || {};
  const out = [];
  const seenRes = new Set();
  const push = (o) => { if (o.res) seenRes.add(o.res); out.push(o); };
  for (const e of d.classes || []) {
    const cl = (srd.classes || []).find((x) => x.id === e.id);
    const subEn = e.subclassEn || CLASSES[e.id]?.subclasses?.[e.subclass]?.en || '';
    for (const f of cl?.f || []) {
      if ((Number(f.lv) || 0) > (Number(e.level) || 0) || (f.sub && f.sub !== subEn)) continue;
      if (/^(Ability Score Improvement|Epic Boon|.* Subclass)$/.test(f.n)) continue;
      const r = resourceFor(d, f.n);
      // une réserve de points (Monk's Focus, Font of Magic) n'est pas une action : ses techniques le sont
      push({ id: f.id || `${e.id}-${slug(f.n)}`, src: 'class', cls: e.id, en: f.n, fr: f.fr || '', lv: f.lv, act: r && POINTS.has(r.id) ? null : actionKind(f.d), cost: fixedCost(f.n, T) || costOf(r, T), res: r?.id, sum: firstSentence(f.d), srd: f.id ? { kind: 'aptitude', id: f.id } : null });
    }
    // Techniques du moine (Monk's Focus, SRD 5.2.1) : coût en points de Credo
    if (e.id === 'monk' && e.level >= 2) {
      const fp = (k) => ({ en: k === 1 ? '1 Focus Point' : '0 or 1 Focus Point', fr: k === 1 ? `1 ${T('Focus Point', 'Point de Credo')}` : `0 ou 1 ${T('Focus Point', 'Point de Credo')}` });
      push({ id: 'monk-flurry-of-blows', src: 'technique', cls: 'monk', en: 'Flurry of Blows', fr: 'Déluge de coups', lv: 2, act: 'bonus', cost: fp(1) });
      push({ id: 'monk-patient-defense', src: 'technique', cls: 'monk', en: 'Patient Defense', fr: 'Patience défensive', lv: 2, act: 'bonus', cost: fp(0) });
      push({ id: 'monk-step-of-the-wind', src: 'technique', cls: 'monk', en: 'Step of the Wind', fr: 'Porté par le vent', lv: 2, act: 'bonus', cost: fp(0) });
    }
  }
  const sp = (srd.species || []).find((x) => x.id === d.species?.id);
  for (const t of sp?.tr || []) {
    const r = resourceFor(d, t.n);
    push({ id: `${sp.id}-${slug(t.n)}`, src: 'species', en: t.n, fr: t.fr || '', act: actionKind(t.d), cost: costOf(r, T), res: r?.id, sum: firstSentence(t.d), srd: { kind: 'espece', id: sp.id } });
  }
  for (const f of Array.isArray(sheet?.feats) ? sheet.feats : []) {
    const id = slug(typeof f === 'string' ? f : f?.id || f?.name);
    const def = (srd.feats || []).find((x) => x.id === id);
    push({ id: `feat-${id}`, src: 'feat', en: def?.n || (typeof f === 'string' ? f : f?.name || id), fr: def?.fr || '', act: def ? actionKind(def.d) : null, sum: def ? firstSentence(def.d) : '', srd: def ? { kind: 'don', id } : null });
  }
  // ressources du moteur sans aptitude correspondante (traits d'espèce absents des données, ressources saisies)
  for (const r of d.resources || []) {
    if (seenRes.has(r.id)) continue;
    const en = r.en || r.nameEn || r.name, fr = r.fr || r.name || '';
    push({ id: `res-${r.id}`, src: r.auto ? 'class' : 'custom', en, fr: fr === en ? '' : fr, act: null, cost: costOf(r, T), res: r.id });
  }
  return out;
}

/** Les trois listes d'un coup : { common, mine, features }. */
export function phrasesFor(sheet, opts = {}) {
  let derived = opts.derived;
  if (sheet && !derived) { try { derived = derive(sheet); } catch (e) { derived = null; } }
  return {
    common: commonPhrases(opts),
    mine: sheet && derived ? sheetPhrases(sheet, { ...opts, derived }) : [],
    features: sheet && derived ? myFeatures(sheet, { ...opts, derived }) : [],
  };
}

/** Phrase lisible dans une langue d'interface : { sit, say (anglais), tr (traduction, en français seulement) }. */
export function localize(p, lang = 'fr') {
  return { sit: lang === 'en' ? p.sit.en : p.sit.fr, say: p.en, tr: lang === 'en' ? '' : p.fr, cost: p.cost ? (lang === 'en' ? p.cost.en : p.cost.fr) : '' };
}
