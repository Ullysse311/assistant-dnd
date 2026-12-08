/* Mode débutant (3.1, JO6) : ce que le mode explique, pur et partagé (core/debutant.js, chargé à la demande, et les
   tests). Rien ici ne touche au DOM ni au serveur.
   - EXPLICATIONS : chaque nombre et chaque mot de la fiche en langage simple (à quoi il sert, d'où il vient), en
     français et en anglais ; les termes de jeu gardent leur nom du SRD 5.2.1 (anglais) et de la VF 2024.
   - CIBLES : ce que l'on peut toucher sur la fiche en mode « Explique-moi » (sélecteur → clé d'explication).
   - decomposer() : d'où vient ce +5 (caractéristique, compétence, sauvegarde, perception passive, maîtrise) ; la CA,
     l'initiative, la vitesse, le DD et l'attaque des sorts gardent leur détail complet (views/_g1-flows.js explainFlow).
   - situationDe() et suggestions() : « Que puis-je faire maintenant ? » selon la situation (hors combat, mon tour,
     tour d'un autre : réaction, à terre à 0 PV), d'après la fiche calculée (derive) et le combat en cours.
   Aucun calcul de règle n'est refait ici : les nombres viennent de derive() ; ce module ne fait que les raconter. */
import { ACTIONS_COMBAT } from './i18n-terms.js';
import { reactionsPossibles, niveauClasse } from './rules/reactions.js';

/** Situations de « Que puis-je faire ? ». */
export const SITUATIONS = /** @type {const} */ (['hors', 'tour', 'attente', 'terre', 'mort']);

/** Explications en langage simple : clé → { fr, en }. */
export const EXPLICATIONS = Object.freeze({
  ac: {
    fr: 'Classe d’armure (CA) : le nombre qu’un ennemi doit atteindre avec son jet d’attaque (un d20 plus son bonus) pour te toucher. Plus elle est haute, plus tu es difficile à toucher. Elle vient de ton armure, de ta Dextérité et d’un éventuel bouclier.',
    en: 'Armor Class (AC): the number an enemy must reach with its attack roll (a d20 plus its bonus) to hit you. The higher it is, the harder you are to hit. It comes from your armor, your Dexterity and any shield.',
  },
  hp: {
    fr: 'Points de vie : ta santé. Les dégâts les font baisser, les soins et les repos les font remonter. À 0, tu tombes inconscient et tu lances des jets contre la mort.',
    en: 'Hit Points: your health. Damage lowers them; healing and rests bring them back. At 0 you fall unconscious and make death saving throws.',
  },
  hpTemp: {
    fr: 'Points de vie temporaires : un coussin au-dessus de tes points de vie. Les dégâts les retirent d’abord. Ils ne se soignent pas et ne s’additionnent pas : on garde le plus grand nombre.',
    en: 'Temporary Hit Points: a cushion on top of your hit points. Damage removes them first. They can’t be healed and don’t stack: you keep the larger amount.',
  },
  init: {
    fr: 'Initiative : au début d’un combat, chacun lance un d20 et ajoute ce nombre ; le plus haut joue en premier. Il vient surtout de ta Dextérité.',
    en: 'Initiative: when a fight starts, everyone rolls a d20 and adds this number; the highest goes first. It mostly comes from your Dexterity.',
  },
  speed: {
    fr: 'Vitesse : la distance que tu peux parcourir pendant ton tour, en plus de ton action. Certains états (À terre, Empoigné…) la réduisent, parfois à 0.',
    en: 'Speed: how far you can move on your turn, on top of your action. Some conditions (Prone, Grappled…) reduce it, sometimes to 0.',
  },
  pb: {
    fr: 'Bonus de maîtrise : ce que tu ajoutes à tout ce que tu sais bien faire (tes armes, tes compétences maîtrisées, les sauvegardes de ta classe, tes sorts). Il dépend de ton niveau : +2 au niveau 1, jusqu’à +6 au niveau 17.',
    en: 'Proficiency Bonus: what you add to everything you’re trained in (your weapons, proficient skills, your class’s saving throws, your spells). It depends on your level: +2 at level 1, up to +6 at level 17.',
  },
  passive: {
    fr: 'Perception passive : ce que tu remarques sans chercher. Le MJ la compare à la discrétion d’une créature cachée ou à un piège. C’est 10 plus ton bonus de Perception.',
    en: 'Passive Perception: what you notice without looking. The GM compares it to a hidden creature’s stealth or to a trap. It is 10 plus your Perception bonus.',
  },
  hitDice: {
    fr: 'Dés de vie : pendant un repos court, tu peux en lancer pour récupérer des points de vie (le dé plus ta Constitution). Un repos long te les rend tous.',
    en: 'Hit Point Dice: during a short rest you can roll them to regain hit points (the die plus your Constitution). A long rest gives them all back.',
  },
  ability: {
    fr: 'Caractéristique : le grand nombre (la valeur) dit ton talent naturel ; le petit (le modificateur) est ce que tu ajoutes au d20. Une valeur de 10 ou 11 donne +0, et chaque tranche de 2 points en plus donne +1.',
    en: 'Ability: the big number (the score) is your natural talent; the small one (the modifier) is what you add to the d20. A score of 10 or 11 gives +0, and every 2 points above that add +1.',
  },
  save: {
    fr: 'Jet de sauvegarde : un d20 plus ce bonus pour résister à un danger (poison, sort, souffle de dragon). Le rond plein signale une sauvegarde de ta classe : ton bonus de maîtrise s’y ajoute.',
    en: 'Saving throw: a d20 plus this bonus to resist a danger (poison, a spell, dragon breath). A filled circle marks one of your class’s saves: your proficiency bonus is added.',
  },
  skill: {
    fr: 'Compétence : un d20 plus ce bonus quand tu tentes quelque chose de risqué (escalader, convaincre, te cacher). Rond plein : compétence maîtrisée (bonus de maîtrise ajouté) ; double : expertise (ajouté deux fois).',
    en: 'Skill: a d20 plus this bonus when you try something risky (climbing, persuading, hiding). Filled circle: proficient (proficiency bonus added); double: expertise (added twice).',
  },
  spellDc: {
    fr: 'DD des sorts : le nombre qu’une cible doit atteindre avec sa sauvegarde pour résister à tes sorts. C’est 8, plus ton bonus de maîtrise, plus le modificateur de ta caractéristique de magie.',
    en: 'Spell save DC: the number a target must reach on its saving throw to resist your spells. It is 8, plus your proficiency bonus, plus your spellcasting ability modifier.',
  },
  spellAttack: {
    fr: 'Attaque des sorts : ce que tu ajoutes au d20 quand un sort demande un jet d’attaque. C’est ton bonus de maîtrise plus le modificateur de ta caractéristique de magie.',
    en: 'Spell attack: what you add to the d20 when a spell calls for an attack roll. It is your proficiency bonus plus your spellcasting ability modifier.',
  },
  slots: {
    fr: 'Emplacements de sorts : ta réserve d’énergie magique. Lancer un sort de niveau 1 ou plus en dépense un (du niveau du sort ou plus haut). Un repos long les rend ; les sorts mineurs n’en coûtent pas.',
    en: 'Spell slots: your store of magical energy. Casting a spell of level 1 or higher spends one (of the spell’s level or higher). A long rest restores them; cantrips cost none.',
  },
  inspiration: {
    fr: 'Inspiration héroïque : un jeton à dépenser pour relancer un dé que tu viens de lancer. Le MJ en donne, souvent pour une belle idée ou un beau moment de jeu.',
    en: 'Heroic Inspiration: a token you spend to reroll a die you just rolled. The GM hands it out, often for a great idea or a great moment.',
  },
  concentration: {
    fr: 'Concentration : certains sorts durent tant que tu te concentres dessus. Un seul à la fois. Quand tu es blessé, une sauvegarde de Constitution décide si tu le gardes.',
    en: 'Concentration: some spells last as long as you focus on them. Only one at a time. When you take damage, a Constitution saving throw decides whether you keep it.',
  },
  deathSaves: {
    fr: 'Jets contre la mort : à 0 point de vie, au début de chacun de tes tours, lance un d20. 10 ou plus : un succès ; moins : un échec. Trois succès : tu es stabilisé. Trois échecs : ton personnage meurt. Un 20 te relève avec 1 point de vie ; un 1 compte pour deux échecs.',
    en: 'Death saving throws: at 0 hit points, at the start of each of your turns, roll a d20. 10 or higher: a success; lower: a failure. Three successes: you are stable. Three failures: your character dies. A 20 brings you back with 1 hit point; a 1 counts as two failures.',
  },
  stable: {
    fr: 'Stabilisé : tu restes inconscient à 0 point de vie, mais tu ne lances plus de jets contre la mort. Un soin te relève ; sinon tu reprends 1 point de vie au bout de 1d4 heures.',
    en: 'Stable: you stay unconscious at 0 hit points, but you no longer make death saving throws. Any healing brings you back; otherwise you regain 1 hit point after 1d4 hours.',
  },
  bloodied: {
    fr: 'En péril : il te reste la moitié de tes points de vie ou moins. Rien ne change dans les règles, mais certains effets en tiennent compte. Pense à te soigner ou à te mettre à l’abri.',
    en: 'Bloodied: you are at half your hit points or fewer. The rules don’t change, but some effects care about it. Think about healing or getting to safety.',
  },
  condition: {
    fr: 'État : un effet qui change ce que tu peux faire (À terre, Empoigné, Effrayé…). Il dure jusqu’à ce que sa cause disparaisse. Touche « Voir la règle » pour tout savoir.',
    en: 'Condition: an effect that changes what you can do (Prone, Grappled, Frightened…). It lasts until its cause ends. Tap “See the rule” for the details.',
  },
  exhaustion: {
    fr: 'Épuisement : la fatigue extrême. Chaque niveau retire 2 à tes tests d20 et réduit ta vitesse ; au niveau 6, le personnage meurt. Un repos long retire un niveau.',
    en: 'Exhaustion: extreme fatigue. Each level takes 2 off your d20 tests and reduces your speed; at level 6 the character dies. A long rest removes one level.',
  },
  advantage: {
    fr: 'Avantage : lance deux d20 et garde le meilleur. Désavantage : garde le moins bon. Si tu as les deux à la fois, ils s’annulent et tu lances un seul d20.',
    en: 'Advantage: roll two d20s and keep the higher. Disadvantage: keep the lower. If you have both at once, they cancel out and you roll a single d20.',
  },
  resource: {
    fr: 'Ressource : une capacité que tu ne peux utiliser qu’un certain nombre de fois. Les ronds pleins sont les utilisations qui restent ; elles reviennent au repos indiqué (court ou long).',
    en: 'Resource: an ability you can only use a set number of times. Filled circles are the uses left; they come back with the rest shown (short or long).',
  },
  rests: {
    fr: 'Repos : un repos court (une heure) permet de lancer des dés de vie et rend certaines ressources ; un repos long (une nuit) rend tous les points de vie, les emplacements de sorts et la plupart des ressources.',
    en: 'Rests: a short rest (one hour) lets you roll hit point dice and restores some resources; a long rest (a night) restores all hit points, spell slots and most resources.',
  },
  level: {
    fr: 'Niveau et classe : la classe est ton métier d’aventurier, le niveau ton expérience. Chaque niveau donne des points de vie et souvent de nouvelles capacités ; ton bonus de maîtrise monte aux niveaux 5, 9, 13 et 17.',
    en: 'Level and class: your class is your adventuring profession, your level is your experience. Each level gives hit points and often new abilities; your proficiency bonus rises at levels 5, 9, 13 and 17.',
  },
  attack: {
    fr: 'Attaque : lance un d20 et ajoute ce bonus ; si le total atteint la CA de la cible, tu touches et tu lances les dégâts. Un 20 naturel est un coup critique : les dés de dégâts sont doublés.',
    en: 'Attack: roll a d20 and add this bonus; if the total reaches the target’s AC you hit and roll damage. A natural 20 is a critical hit: damage dice are doubled.',
  },
});

/**
 * Ce que l'on peut toucher sur la fiche en mode « Explique-moi » : [sélecteur, clé], du plus précis au plus général
 * (le premier ancêtre qui correspond l'emporte). Les nombres détaillés par la fiche (CA, initiative, vitesse, DD et
 * attaque des sorts, sauvegardes) ont leur bouton data-a="g1-explain" : la clé est alors son data-k.
 */
export const CIBLES = Object.freeze([
  ['.esp-temp', 'hpTemp'],
  ['[data-a="g1-explain"][data-k]', '@k'],
  ['.esp-kv > div:nth-of-type(1)', 'pb'],
  ['.esp-kv > div:nth-of-type(2)', 'passive'],
  ['.esp-kv > div:nth-of-type(3)', 'hitDice'],
  ['.esp-abil-b', 'ability'],
  ['.esp-save', 'save'],
  ['.esp-skill', 'skill'],
  ['.esp-cond', 'condition'],
  ['.esp-condrow .pill', 'exhaustion'],
  ['.esp-conc, [data-a="f-conc"]', 'concentration'],
  ['[data-a="f-insp"]', 'inspiration'],
  ['.esp-death', 'deathSaves'],
  ['.esp-slotrow', 'slots'],
  ['.esp-res', 'resource'],
  ['.fd-rollmode', 'advantage'],
  ['.esp-hpblock .hp, .esp-hpblock .bar', 'hp'],
  ['.fd-classline', 'level'],
]);

/** Titre d'une explication : terme de jeu (nom anglais du SRD 5.2.1, nom de la VF 2024). */
export const TITRES = Object.freeze({
  ac: { en: 'Armor Class', fr: 'Classe d’armure' }, hp: { en: 'Hit Points', fr: 'Points de vie' },
  hpTemp: { en: 'Temporary Hit Points', fr: 'Points de vie temporaires' }, init: { en: 'Initiative', fr: 'Initiative' },
  speed: { en: 'Speed', fr: 'Vitesse' }, pb: { en: 'Proficiency Bonus', fr: 'Bonus de maîtrise' },
  passive: { en: 'Passive Perception', fr: 'Perception passive' }, hitDice: { en: 'Hit Point Dice', fr: 'Dés de vie' },
  ability: { en: 'Ability Scores', fr: 'Caractéristiques' }, save: { en: 'Saving Throw', fr: 'Jet de sauvegarde' },
  skill: { en: 'Skill', fr: 'Compétence' }, spellDc: { en: 'Spell Save DC', fr: 'DD des sorts' },
  spellAttack: { en: 'Spell Attack', fr: 'Attaque de sort' }, slots: { en: 'Spell Slots', fr: 'Emplacements de sorts' },
  inspiration: { en: 'Heroic Inspiration', fr: 'Inspiration héroïque' }, concentration: { en: 'Concentration', fr: 'Concentration' },
  deathSaves: { en: 'Death Saving Throws', fr: 'Jets de sauvegarde contre la mort' }, stable: { en: 'Stable', fr: 'Stabilisé' },
  bloodied: { en: 'Bloodied', fr: 'En péril' }, condition: { en: 'Conditions', fr: 'États' },
  exhaustion: { en: 'Exhaustion', fr: 'Épuisement' }, advantage: { en: 'Advantage', fr: 'Avantage' },
  resource: { en: 'Resources', fr: 'Ressources' }, rests: { en: 'Short Rest', fr: 'Repos court' },
  level: { en: 'Level', fr: 'Niveau' }, attack: { en: 'Attack Roll', fr: 'Jet d’attaque' },
});

/** Clé d'explication d'un bouton « d'où vient ce nombre » (data-k de explainFlow : ac, init, save.dex…). */
export function cleDuDetail(k) {
  const s = String(k || '');
  if (s.startsWith('save.')) return 'save';
  if (s === 'hpMax') return 'hp';
  return Object.prototype.hasOwnProperty.call(EXPLICATIONS, s) ? s : null;
}

/** Terme de jeu (nom anglais du SRD ou nom français) → clé d'explication, ou null. */
const TERMES = new Map([
  ['armor class', 'ac'], ['classe d’armure', 'ac'], ["classe d'armure", 'ac'],
  ['hit points', 'hp'], ['points de vie', 'hp'],
  ['temporary hit points', 'hpTemp'], ['points de vie temporaires', 'hpTemp'],
  ['initiative', 'init'], ['speed', 'speed'], ['vitesse', 'speed'],
  ['proficiency bonus', 'pb'], ['bonus de maîtrise', 'pb'], ['proficiency', 'pb'], ['maîtrise', 'pb'],
  ['passive perception', 'passive'], ['perception passive', 'passive'],
  ['hit point dice', 'hitDice'], ['hit dice', 'hitDice'], ['dés de vie', 'hitDice'],
  ['saving throw', 'save'], ['saving throws', 'save'], ['jet de sauvegarde', 'save'], ['jets de sauvegarde', 'save'],
  ['skills', 'skill'], ['skill', 'skill'], ['compétences', 'skill'], ['compétence', 'skill'],
  ['heroic inspiration', 'inspiration'], ['inspiration héroïque', 'inspiration'],
  ['concentration', 'concentration'],
  ['death saving throws', 'deathSaves'], ['death saving throw', 'deathSaves'],
  ['jets de sauvegarde contre la mort', 'deathSaves'], ['jet de sauvegarde contre la mort', 'deathSaves'],
  ['stable', 'stable'], ['stabilisé', 'stable'], ['bloodied', 'bloodied'], ['en péril', 'bloodied'],
  ['exhaustion', 'exhaustion'], ['épuisement', 'exhaustion'],
  ['advantage', 'advantage'], ['avantage', 'advantage'], ['disadvantage', 'advantage'], ['désavantage', 'advantage'],
  ['short rest', 'rests'], ['repos court', 'rests'], ['long rest', 'rests'], ['repos long', 'rests'],
  ['spell slots', 'slots'], ['emplacements de sorts', 'slots'], ['pact magic', 'slots'], ['magie de pacte', 'slots'],
  ['attack roll', 'attack'], ["jet d'attaque", 'attack'], ['jet d’attaque', 'attack'],
]);
export function cleDuTerme(...noms) {
  for (const n of noms) {
    const k = TERMES.get(String(n || '').trim().toLowerCase());
    if (k) return k;
  }
  return null;
}

/** Texte d'une explication dans la langue voulue ('fr' par défaut), ou ''. */
export function expliquer(cle, lang = 'fr') {
  const e = EXPLICATIONS[cle];
  return e ? (lang === 'en' ? e.en : e.fr) : '';
}

const signe = (n) => (n >= 0 ? `+${n}` : `${n}`);
const modDe = (score) => Math.floor((Number(score) - 10) / 2);

/**
 * D'où vient ce nombre : { total, parts: [{ en, fr, value }], texte? } pour une caractéristique, une compétence, une
 * sauvegarde, la perception passive ou le bonus de maîtrise ; null pour le reste (explainFlow s'en charge).
 * Les parts additionnées donnent toujours le total affiché par la fiche (reste : « autres bonus »).
 * @param {any} d fiche calculée (derive)
 * @param {string} cle clé d'explication
 * @param {string} [id] caractéristique (str…) ou compétence (stealth…)
 */
export function decomposer(d, cle, id) {
  if (!d) return null;
  const reste = (total, parts) => {
    const r = total - parts.reduce((t, p) => t + p.value, 0);
    return r ? [...parts, { en: 'Other bonuses', fr: 'Autres bonus', value: r }] : parts;
  };
  if (cle === 'ability' && d.abilities?.[id] != null) {
    const score = Number(d.abilities[id]);
    const mod = Number(d.mods?.[id] ?? modDe(score));
    return { total: mod, score, parts: [{ en: `Score ${score}: (${score} − 10) ÷ 2, rounded down`, fr: `Valeur ${score} : (${score} − 10) ÷ 2, arrondi en dessous`, value: mod }] };
  }
  if (cle === 'skill' && d.skills?.[id]) {
    const s = d.skills[id];
    const ab = d.saves?.[s.ab] || {};
    /** @type {{ en: string, fr: string, value: number, terme?: boolean }[]} */
    const parts = [{ en: ab.en || s.ab, fr: ab.fr || s.ab, value: Number(d.mods?.[s.ab] || 0), terme: true }];
    if (s.prof === 2) parts.push({ en: 'Expertise (proficiency × 2)', fr: 'Expertise (maîtrise × 2)', value: 2 * d.pb });
    else if (s.prof) parts.push({ en: 'Proficiency', fr: 'Maîtrise', value: d.pb, terme: true });
    return { total: s.bonus, parts: reste(s.bonus, parts), nom: { en: s.en, fr: s.fr } };
  }
  if (cle === 'save' && d.saves?.[id]) {
    const s = d.saves[id];
    const parts = (s.parts || []).map((p) => ({ en: p.en, fr: p.fr, value: Number(p.value) || 0, terme: true }));
    return { total: s.bonus, parts: reste(s.bonus, parts.length ? parts : [{ en: s.en, fr: s.fr, value: Number(d.mods?.[id] || 0), terme: true }]), nom: { en: s.en, fr: s.fr } };
  }
  if (cle === 'passive' && d.passive) {
    const total = Number(d.passive.perception);
    const per = d.skills?.perception;
    /** @type {{ en: string, fr: string, value: number, terme?: boolean }[]} */
    const parts = [{ en: 'Base', fr: 'Base', value: 10 }];
    if (per) parts.push({ en: 'Perception', fr: 'Perception', value: Number(per.bonus), terme: true });
    return { total, parts: reste(total, parts) };
  }
  if (cle === 'pb' && d.pb != null) {
    const lvl = Number(d.level) || 1;
    return { total: d.pb, parts: [{ en: `Level ${lvl}: ${signe(d.pb)} (levels 1–4: +2, 5–8: +3, 9–12: +4, 13–16: +5, 17–20: +6)`, fr: `Niveau ${lvl} : ${signe(d.pb)} (niveaux 1 à 4 : +2, 5 à 8 : +3, 9 à 12 : +4, 13 à 16 : +5, 17 à 20 : +6)`, value: d.pb }] };
  }
  return null;
}

/**
 * Situation du joueur pour « Que puis-je faire ? ».
 * @param {{ d?: any, combat?: any, charId?: string, userId?: string }} o d : fiche calculée ; combat : combat en cours
 *   (GET /combat → current) ; charId : mon personnage ; userId : moi.
 * @returns {'hors'|'tour'|'attente'|'terre'|'mort'}
 */
export function situationDe({ d = null, combat = null, charId = '', userId = '' } = {}) {
  if (d?.dead) return 'mort';
  if (d && d.hp && d.hp.current <= 0) return 'terre';
  if (!combat || combat.status !== 'active') return 'hors';
  const cur = combat.turnId ? (combat.order || []).find((c) => c.id === combat.turnId) : null;
  if (cur && ((charId && cur.characterId === charId) || (!cur.characterId && userId && cur.ownerId === userId))) return 'tour';
  return 'attente';
}

const ACT = new Map(ACTIONS_COMBAT.map((a) => [a.id, a]));
/** Ce que fait chaque action du combat (SRD 5.2.1, « Actions »), en une phrase. */
const POURQUOI = {
  attack: { fr: 'Frapper avec une arme ou à mains nues : un d20 plus ton bonus d’attaque contre la CA de la cible.', en: 'Strike with a weapon or unarmed: a d20 plus your attack bonus against the target’s AC.' },
  magic: { fr: 'Lancer un sort ou utiliser un objet magique.', en: 'Cast a spell or use a magic item.' },
  dash: { fr: 'Doubler ton déplacement pour ce tour.', en: 'Double your movement for this turn.' },
  disengage: { fr: 'T’éloigner sans subir d’attaque d’opportunité.', en: 'Move away without provoking opportunity attacks.' },
  dodge: { fr: 'Les attaques contre toi ont un désavantage jusqu’à ton prochain tour.', en: 'Attacks against you have disadvantage until your next turn.' },
  help: { fr: 'Donner l’avantage à un allié pour son prochain test ou sa prochaine attaque.', en: 'Give an ally advantage on their next check or attack.' },
  hide: { fr: 'Un test de Dextérité (Discrétion) pour disparaître aux yeux des ennemis.', en: 'A Dexterity (Stealth) check to vanish from enemies’ sight.' },
  ready: { fr: 'Préparer une action qui partira sur un signal que tu choisis.', en: 'Prepare an action that goes off on a trigger you choose.' },
  search: { fr: 'Un test de Sagesse pour remarquer ce qui est caché (Perception, Perspicacité…).', en: 'A Wisdom check to notice what is hidden (Perception, Insight…).' },
  study: { fr: 'Un test d’Intelligence pour se souvenir ou comprendre (Arcanes, Histoire, Investigation…).', en: 'An Intelligence check to recall or figure something out (Arcana, History, Investigation…).' },
  influence: { fr: 'Parler pour convaincre, tromper ou intimider : un test de Charisme ou de Sagesse.', en: 'Talk to persuade, deceive or intimidate: a Charisma or Wisdom check.' },
  utilize: { fr: 'Se servir d’un objet ordinaire : ouvrir une porte, boire une potion, allumer une torche.', en: 'Use an ordinary object: open a door, drink a potion, light a torch.' },
  'opportunity-attack': { fr: 'Quand un ennemi quitte ton allonge, tu peux le frapper une fois (c’est ta réaction).', en: 'When an enemy leaves your reach, you can strike it once (it uses your reaction).' },
};
/** Réactions du moteur (rules/reactions.js), en une phrase. */
const POURQUOI_REACTION = {
  shield: { fr: 'Sort de réaction : +5 à ta CA contre l’attaque qui te touche, jusqu’au début de ton prochain tour (un emplacement de niveau 1).', en: 'Reaction spell: +5 to your AC against the attack that hits you, until the start of your next turn (a level 1 slot).' },
  'uncanny-dodge': { fr: 'Quand une attaque te touche, tu divises ses dégâts par deux.', en: 'When an attack hits you, you halve its damage.' },
  deflect: { fr: 'Quand une attaque te touche, tu réduis ses dégâts (1d10 + Dextérité + niveau de moine).', en: 'When an attack hits you, you reduce its damage (1d10 + Dexterity + monk level).' },
  'deflect-missiles': { fr: 'Quand une attaque à distance te touche, tu réduis ses dégâts.', en: 'When a ranged attack hits you, you reduce its damage.' },
  counterspell: { fr: 'Sort de réaction : interrompre le sort qu’une créature est en train de lancer (un emplacement de niveau 3).', en: 'Reaction spell: interrupt a spell a creature is casting (a level 3 slot).' },
};
const action = (id, extra = {}) => {
  const a = ACT.get(id);
  return { id, en: a?.en || id, fr: a?.fr || id, rule: a?.en || id, why: POURQUOI[id] || null, ...extra };
};
const aptitude = (f, why = null) => ({ id: `f:${f.id}`, en: f.en, fr: f.fr, rule: f.en, why });

/** Réactions possibles quand ce n'est pas mon tour (moteur : reactionsPossibles), dédoublonnées. */
function reactionsHorsTour(sheet, d) {
  if (!sheet) return [];
  const vues = new Map();
  const occasions = [{ type: 'attaque', touche: true, ca: d?.ac, total: d?.ac }, { type: 'portee' }, { type: 'sort' }];
  for (const o of occasions) for (const r of reactionsPossibles(sheet, o, { d })) if (!vues.has(r.id)) vues.set(r.id, r);
  return [...vues.values()];
}

/**
 * « Que puis-je faire maintenant ? » : groupes [{ id, items: [{ id, en, fr, rule, why?, n? }] }] pour la situation.
 * Groupes : move (déplacement, n : vitesse en pieds), action, bonus (action bonus), reaction, free (sans action),
 * explore (hors combat), rest (repos), state (à terre, mort). rule : nom anglais pour trouver la règle (glossaire,
 * action, aptitude de classe) dans la version de règles de la campagne, ou null ; texte : libellé ordinaire (pas un
 * terme de jeu).
 * @param {string} situation voir SITUATIONS
 * @param {any} d fiche calculée (derive)
 * @param {any} [sheet] fiche (réactions possibles : sort Shield préparé, réaction déjà prise ce round…)
 */
export function suggestions(situation, d, sheet = null) {
  const feats = Array.isArray(d?.features) ? d.features.filter((f) => f && f.available !== false) : [];
  const de = (kind) => feats.filter((f) => f.action === kind);
  const groupes = [];
  const add = (id, items) => { const l = items.filter(Boolean); if (l.length) groupes.push({ id, items: l }); };
  if (situation === 'mort') {
    add('state', [{ id: 'dead', en: 'Dead', fr: 'Mort', rule: 'Dead', why: { fr: 'Ton personnage est mort. Seule une magie puissante, ou le MJ, peut le ramener. Tu peux annuler la dernière modification si c’était une erreur.', en: 'Your character is dead. Only powerful magic, or the GM, can bring them back. You can undo the last change if it was a mistake.' } }]);
    return groupes;
  }
  if (situation === 'terre') {
    const stable = !!d?.stable;
    add('state', [stable
      ? { id: 'stable', en: 'Stable', fr: 'Stabilisé', rule: 'Stable', why: EXPLICATIONS.stable }
      : { id: 'death-save', en: 'Death Saving Throw', fr: 'Jet de sauvegarde contre la mort', rule: 'Death Saving Throw', why: EXPLICATIONS.deathSaves },
    { id: 'wait-help', en: 'Unconscious', fr: 'Inconscient', rule: 'Unconscious', why: { fr: 'Tu ne peux ni agir ni bouger. Un allié peut te soigner ou te stabiliser (test de Sagesse (Médecine) DD 10).', en: 'You can’t act or move. An ally can heal you or stabilize you (DC 10 Wisdom (Medicine) check).' } }]);
    return groupes;
  }
  if (situation === 'tour') {
    add('move', [{ id: 'move', en: 'Speed', fr: 'Vitesse', rule: 'Speed', n: Number(d?.speed) || 0, why: { fr: 'Te déplacer, avant, après ou entre tes actions. Tu peux couper ton déplacement en plusieurs morceaux.', en: 'Move before, after or between your actions. You can split your movement into several parts.' } }]);
    add('action', [
      (d?.attacks || []).length || d?.unarmed ? action('attack') : null,
      (d?.spellcasting || []).length ? action('magic') : null,
      ...de('action').map((f) => aptitude(f)), ...de('magic').map((f) => aptitude(f)),
      action('dash'), action('disengage'), action('dodge'), action('help'), action('hide'), action('ready'),
    ]);
    const rogue = sheet ? niveauClasse(sheet, 'rogue') : 0;
    add('bonus', [
      ...de('bonus').map((f) => aptitude(f)),
      rogue >= 2 ? { id: 'cunning-action', en: 'Cunning Action', fr: 'Ruse', rule: 'Cunning Action', why: { fr: 'Pointe, Désengagement ou Furtivité en action bonus : tu gardes ton action.', en: 'Dash, Disengage or Hide as a bonus action: you keep your action.' } } : null,
    ]);
    add('free', de('free').map((f) => aptitude(f)));
    return groupes;
  }
  if (situation === 'attente') {
    const r = reactionsHorsTour(sheet, d).map((x) => (x.id === 'opportunity' ? action('opportunity-attack') : { id: `r:${x.id}`, en: x.en, fr: x.fr, rule: x.en, why: POURQUOI_REACTION[x.id] || null }));
    add('reaction', r.length ? [...r, ...de('reaction').map((f) => aptitude(f))] : [{ id: 'reaction-used', en: 'Reaction', fr: 'Réaction', rule: 'Reaction', why: { fr: 'Ta réaction est déjà prise ce round (ou un état t’empêche d’agir) : elle revient au début de ton prochain tour.', en: 'Your reaction is already used this round (or a condition stops you acting): it comes back at the start of your next turn.' } }]);
    add('state', [{ id: 'plan', texte: true, en: 'Get ready', fr: 'Prépare-toi', rule: null, why: { fr: 'En attendant ton tour : regarde qui est proche, qui est blessé, et prépare ton idée. Le MJ peut te demander une sauvegarde à tout moment.', en: 'While you wait: look at who is close, who is hurt, and plan your move. The GM may ask for a saving throw at any time.' } }]);
    return groupes;
  }
  // hors combat : explorer, parler, se reposer, ses points forts
  add('explore', [action('search'), action('study'), action('influence'), action('utilize'), action('hide')]);
  const hp = d?.hp;
  const blesse = hp && hp.current < hp.max;
  add('rest', [
    { id: 'short-rest', en: 'Short Rest', fr: 'Repos court', rule: 'Short Rest', why: blesse ? { fr: 'Une heure de pause : lance des dés de vie pour récupérer des points de vie.', en: 'An hour’s break: roll hit point dice to regain hit points.' } : EXPLICATIONS.rests },
    { id: 'long-rest', en: 'Long Rest', fr: 'Repos long', rule: 'Long Rest', why: { fr: 'Une nuit de repos : tous tes points de vie, tes emplacements de sorts et la plupart de tes ressources reviennent.', en: 'A night’s rest: all your hit points, spell slots and most resources come back.' } },
  ]);
  return groupes;
}

/** Meilleures compétences (hors combat : « tu es doué pour… ») : [{ id, en, fr, bonus }], au plus n. */
export function pointsForts(d, n = 3) {
  const sk = d?.skills || {};
  return Object.entries(sk).map(([id, s]) => ({ id, en: s.en, fr: s.fr, bonus: Number(s.bonus) || 0, prof: s.prof || 0 }))
    .sort((a, b) => (b.bonus - a.bonus) || (b.prof - a.prof) || a.id.localeCompare(b.id)).slice(0, n);
}
