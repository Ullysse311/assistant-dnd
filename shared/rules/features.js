/* Aptitudes du SRD 5.2.1 « en un geste » (R9) : action `feature` qui dépense la ressource, applique ce que le SRD décrit
   (soins, PV temporaires, effet en cours, récupération) et coche l'action bonus ou la réaction du tour.
   Règle d'or : une aptitude que le SRD introduit par « you can » n'est jamais appliquée seule. Elle est faite à la demande
   (action feature) ou PROPOSÉE (messages avec `offer` : { action, args }) quand son déclencheur survient
   (initiative, tomber à 0 PV, attaque qui touche). Seules les règles sans choix sont automatiques (Perfect Focus,
   Superior Inspiration au jet d'initiative).
   Module pur : character.js fournit ses outils par injection (featureActions(K)). */
import { classStats, getSpecies, profBonus } from './classes.js';
import { worn } from './items.js';
import { incapacitated } from './effects.js';
import { FEATURE_FR } from './progression.js';
import { creatureName } from '../creatures.js';

const classLevel = (s, id) => (s.classes || []).filter((e) => e.id === id).reduce((t, e) => t + e.level, 0);
const subLevel = (s, id, sub) => (s.classes || []).filter((e) => e.id === id && e.subclass === sub).reduce((t, e) => t + e.level, 0);
const maDie = (s) => `1d${classStats('monk', classLevel(s, 'monk')).martialArts || 6}`;

/**
 * Définitions : { id, en, fr, page, req(s) → niveau ou 0, resource?, cost?, action: 'bonus'|'reaction'|'action'|'magic'|'free',
 *   trigger?: 'initiative'|'zero-hp'|'hit', variants?, run(s, a, X) → { d, msgs } }.
 * X : outils (roll, heal, tempHp, addEffect, endConcentration, t, M, fail, regain, lvl).
 */
export const FEATURES = [
  // ---------------- Moine (p. 50-53)
  { id: 'flurry-of-blows', en: 'Flurry of Blows', fr: 'Déluge de coups', page: 50, req: (s) => (classLevel(s, 'monk') >= 2 ? 1 : 0), resource: 'focus', cost: 1, action: 'bonus',
    run: (s, a, X) => ({ d: X.t(`${classLevel(s, 'monk') >= 10 ? 3 : 2} frappes à mains nues en action bonus`, `${classLevel(s, 'monk') >= 10 ? 3 : 2} Unarmed Strikes as a Bonus Action`) }) },
  { id: 'patient-defense', en: 'Patient Defense', fr: 'Patience défensive', page: 50, req: (s) => (classLevel(s, 'monk') >= 2 ? 1 : 0), resource: 'focus', cost: (a) => (a.focus === false ? 0 : 1), action: 'bonus',
    run: (s, a, X) => {
      if (a.focus === false) return { d: X.t('Disengage (Désengagement) en action bonus', 'Disengage as a Bonus Action') };
      X.addEffect({ feature: 'dodge', en: 'Dodge', fr: 'Esquive', rounds: 1 });
      let d = X.t('Disengage + Dodge (Désengagement et Esquive) en action bonus', 'Disengage and Dodge as a Bonus Action');
      if (classLevel(s, 'monk') >= 10) { const r = X.roll(`2${maDie(s).slice(1)}`, a.given); X.tempHp(r.total); d += X.t(` · ${r.total} PV temporaires (${r.detail})`, ` · ${r.total} Temporary HP (${r.detail})`); }
      return { d };
    } },
  { id: 'step-of-the-wind', en: 'Step of the Wind', fr: 'Porté par le vent', page: 51, req: (s) => (classLevel(s, 'monk') >= 2 ? 1 : 0), resource: 'focus', cost: (a) => (a.focus === false ? 0 : 1), action: 'bonus',
    run: (s, a, X) => ({ d: a.focus === false ? X.t('Dash (Pointe) en action bonus', 'Dash as a Bonus Action') : X.t('Disengage + Dash en action bonus, saut doublé', 'Disengage and Dash as a Bonus Action, jump distance doubled') }) },
  { id: 'stunning-strike', en: 'Stunning Strike', fr: 'Frappe étourdissante', page: 51, req: (s) => (classLevel(s, 'monk') >= 5 ? 1 : 0), resource: 'focus', cost: 1, action: 'free', trigger: 'hit',
    run: (s, a, X) => ({ d: X.t(`sauvegarde de Constitution DD ${8 + X.md.wis + X.pb} : Étourdi jusqu’au début de ton prochain tour (réussite : vitesse divisée par deux, prochaine attaque contre lui avec avantage)`, `Constitution save DC ${8 + X.md.wis + X.pb}: Stunned until the start of your next turn (success: Speed halved, next attack against it has Advantage)`) }) },
  { id: 'deflect-redirect', en: 'Deflect Attacks: redirect', fr: 'Déviation d’assaut : renvoi', page: 51, req: (s) => (classLevel(s, 'monk') >= 3 ? 1 : 0), resource: 'focus', cost: 1, action: 'free',
    run: (s, a, X) => { const r = X.roll(`2${maDie(s).slice(1)}${X.md.dex ? (X.md.dex > 0 ? '+' : '') + X.md.dex : ''}`, a.given); return { d: X.t(`sauvegarde de Dextérité DD ${8 + X.md.wis + X.pb} ou ${r.total} dégâts (${r.detail})`, `Dexterity save DC ${8 + X.md.wis + X.pb} or ${r.total} damage (${r.detail})`), data: { damage: r.total } }; } },
  { id: 'uncanny-metabolism', en: 'Uncanny Metabolism', fr: 'Métabolisme surnaturel', page: 51, req: (s) => (classLevel(s, 'monk') >= 2 ? 1 : 0), resource: 'uncanny-metabolism', cost: 1, action: 'free', trigger: 'initiative', whileIncap: true,
    run: (s, a, X) => {
      // « When you roll Initiative, you can regain… » (p. 51) : seulement au jet d'initiative (audit 2.0, N29)
      if (!a.atInitiative) X.fail(X.t('Uncanny Metabolism (Métabolisme surnaturel) s’utilise quand tu lances l’initiative.', 'Uncanny Metabolism is used when you roll Initiative.'), 'trigger-initiative');
      const f = X.regain('focus', 'all');
      const r = X.roll(`${maDie(s)}+${classLevel(s, 'monk')}`, a.given);
      const h = X.heal(r.total);
      return { d: X.t(`Focus Points +${f} · PV +${h} (${r.detail})`, `Focus Points +${f} · HP +${h} (${r.detail})`) };
    } },
  { id: 'wholeness-of-body', en: 'Wholeness of Body', fr: 'Plénitude physique', page: 52, req: (s) => (subLevel(s, 'monk', 'warrior-of-the-open-hand') >= 6 ? 1 : 0), resource: 'wholeness-of-body', cost: 1, action: 'bonus',
    run: (s, a, X) => { const r = X.roll(maDie(s), a.given); const n = Math.max(1, r.total + X.md.wis); const h = X.heal(n); return { d: X.t(`PV +${h} (${r.detail} ${X.md.wis >= 0 ? '+' : '−'} ${Math.abs(X.md.wis)})`, `HP +${h} (${r.detail} ${X.md.wis >= 0 ? '+' : '−'} ${Math.abs(X.md.wis)})`) }; } },
  { id: 'quivering-palm', en: 'Quivering Palm', fr: 'Paume vibratoire', page: 52, req: (s) => (subLevel(s, 'monk', 'warrior-of-the-open-hand') >= 17 ? 1 : 0), resource: 'focus', cost: 4, action: 'free', trigger: 'hit',
    run: (s, a, X) => ({ d: X.t(`vibrations : sauvegarde de Constitution DD ${8 + X.md.wis + X.pb}, 10d12 dégâts de force (moitié si réussite)`, `vibrations: Constitution save DC ${8 + X.md.wis + X.pb}, 10d12 Force damage (half on a success)`) }) },
  { id: 'superior-defense', en: 'Superior Defense', fr: 'Défense supérieure', page: 52, req: (s) => (classLevel(s, 'monk') >= 18 ? 1 : 0), resource: 'focus', cost: 3, action: 'free',
    run: (s, a, X) => { X.addEffect({ feature: 'superior-defense', en: 'Superior Defense', fr: 'Défense supérieure', rounds: 10, endsOnIncap: true }); return { d: X.t('1 minute : résistance à tous les dégâts sauf force', '1 minute: Resistance to all damage except Force') }; } },
  // ---------------- Guerrier (p. 48-49)
  { id: 'second-wind', en: 'Second Wind', fr: 'Second souffle', page: 48, req: (s) => (classLevel(s, 'fighter') >= 1 ? 1 : 0), resource: 'second-wind', cost: 1, action: 'bonus',
    run: (s, a, X) => { const r = X.roll(`1d10+${classLevel(s, 'fighter')}`, a.given); const h = X.heal(r.total); return { d: X.t(`PV +${h} (${r.detail})`, `HP +${h} (${r.detail})`) }; } },
  { id: 'action-surge', en: 'Action Surge', fr: 'Fougue', page: 48, req: (s) => (classLevel(s, 'fighter') >= 2 ? 1 : 0), resource: 'action-surge', cost: 1, action: 'free',
    run: (s, a, X) => ({ d: X.t('une action de plus ce tour (pas l’action Magie)', 'one additional action this turn (not the Magic action)') }) },
  { id: 'indomitable', en: 'Indomitable', fr: 'Inflexible', page: 48, req: (s) => (classLevel(s, 'fighter') >= 9 ? 1 : 0), resource: 'indomitable', cost: 1, action: 'free', whileIncap: true,
    run: (s, a, X) => ({ d: X.t(`relance la sauvegarde ratée avec +${classLevel(s, 'fighter')}`, `reroll the failed save with +${classLevel(s, 'fighter')}`) }) },
  // ---------------- Barbare (p. 28-29)
  { id: 'rage', en: 'Rage', fr: 'Rage', page: 28, req: (s) => (classLevel(s, 'barbarian') >= 1 ? 1 : 0), resource: 'rage', cost: 1, action: 'bonus',
    run: (s, a, X) => {
      if (worn(s).armor?.type === 'heavy') X.fail(X.t('Pas de Rage en armure lourde (SRD p. 28).', "You can't enter your Rage while wearing Heavy armor (SRD p. 28)."), 'rage-heavy-armor');
      X.endConcentration([X.t('Rage', 'Rage'), 'Rage']);
      // Rage persistante (barbare 15, p. 30) : ne prend fin que sous Inconscient (pas seulement Incapable d'agir)
      const persistent = classLevel(s, 'barbarian') >= 15;
      X.addEffect({ feature: 'rage', en: 'Rage', fr: 'Rage', rounds: 0, ...(persistent ? { endsOn: 'unconscious' } : { endsOnIncap: true }) });
      // Rage aveugle (Berserker 6, p. 30) : immunité à Charmé et Effrayé ; ces états prennent fin en entrant en Rage
      if (subLevel(s, 'barbarian', 'path-of-the-berserker') >= 6) {
        for (const cid of ['charmed', 'frightened']) {
          if ((s.conditions || []).some((c) => c.id === cid)) {
            X.removeCondition(cid);
            X.msg('info', X.t(`Rage aveugle : fin de l’état ${cid === 'charmed' ? 'Charmé' : 'Effrayé'}.`, `Mindless Rage: the ${cid === 'charmed' ? 'Charmed' : 'Frightened'} condition ends.`), 'condition-immune', { condition: cid });
          }
        }
      }
      const dmg = classStats('barbarian', classLevel(s, 'barbarian')).rageDamage;
      return { d: X.t(`résistance contondant/perforant/tranchant, +${dmg} aux dégâts avec la Force, avantage aux tests et sauvegardes de Force ; ni concentration ni sorts`,
        `Resistance to Bludgeoning, Piercing and Slashing, +${dmg} Strength damage, Advantage on Strength checks and saves; no Concentration or spells`) };
    } },
  { id: 'persistent-rage', en: 'Persistent Rage', fr: 'Rage persistante', page: 30, req: (s) => (classLevel(s, 'barbarian') >= 15 ? 1 : 0), action: 'free', trigger: 'initiative', whileIncap: true,
    run: (s, a, X) => {
      // « When you roll Initiative, you can regain all expended uses of Rage… you can't do so again until you finish a Long Rest »
      if (!a.atInitiative) X.fail(X.t('Rage persistante s’utilise quand tu lances l’initiative.', 'Persistent Rage is used when you roll Initiative.'), 'trigger-initiative');
      if (s.featureUses?.['persistent-rage']) X.fail(X.t('Rage persistante déjà utilisée : il faut un repos long.', 'Persistent Rage already used: you need a Long Rest.'), 'resource-empty');
      const n = X.regain('rage', 'all');
      s.featureUses = { ...(s.featureUses || {}), 'persistent-rage': true };
      return { d: X.t(`Rage +${n}`, `Rage +${n}`) };
    } },
  // ---------------- Paladin (p. 53-55), Clerc (p. 37), Barde (p. 31), Druide (p. 42-43)
  { id: 'lay-on-hands', en: 'Lay On Hands', fr: 'Imposition des mains', page: 53, req: (s) => (classLevel(s, 'paladin') >= 1 ? 1 : 0), resource: 'lay-on-hands', cost: (a) => (a.cure ? 5 : Math.max(1, Math.trunc(Number(a.n ?? a.amount) || 0))), action: 'bonus',
    run: (s, a, X) => {
      if (a.cure) {
        if (a.target !== 'other') X.removeCondition('poisoned');
        return { d: X.t('5 points : fin de l’état Empoisonné', '5 points: Poisoned condition removed') };
      }
      const n = Math.max(1, Math.trunc(Number(a.n ?? a.amount) || 0));
      if (a.target === 'other') return { d: X.t(`${n} PV rendus à la créature touchée`, `${n} HP restored to the creature touched`) };
      const h = X.heal(n);
      return { d: X.t(`PV +${h}`, `HP +${h}`) };
    } },
  { id: 'divine-spark', en: 'Divine Spark', fr: 'Étincelle divine', page: 37, req: (s) => (classLevel(s, 'cleric') >= 2 ? 1 : 0), resource: 'channel-divinity', cost: 1, action: 'magic',
    run: (s, a, X) => {
      const n = classStats('cleric', classLevel(s, 'cleric')).divineSparkDice || 1;
      const r = X.roll(`${n}d8${X.md.wis ? (X.md.wis > 0 ? '+' : '') + X.md.wis : ''}`, a.given);
      // « you point your Holy Symbol at another creature you can see within 30 feet of yourself » (p. 37) : jamais sur soi
      // (audit 2.0, N9) ; le soin vise une autre créature, il est seulement annoncé
      if (a.target === 'self') X.fail(X.t('Étincelle divine vise une autre créature que toi (SRD p. 37).', 'Divine Spark targets another creature, not yourself (SRD p. 37).'), 'target-other-only');
      const dc = 8 + X.md.wis + X.pb;
      return { d: a.mode === 'heal' ? X.t(`${r.total} PV rendus à la créature visée (${r.detail})`, `${r.total} HP restored to the target (${r.detail})`) : X.t(`sauvegarde de Constitution DD ${dc} : ${r.total} dégâts nécrotiques ou radiants (moitié si réussite) (${r.detail})`, `Constitution save DC ${dc}: ${r.total} Necrotic or Radiant damage (half on a success) (${r.detail})`), data: { total: r.total } };
    } },
  { id: 'turn-undead', en: 'Turn Undead', fr: 'Renvoi des morts-vivants', page: 37, req: (s) => (classLevel(s, 'cleric') >= 2 ? 1 : 0), resource: 'channel-divinity', cost: 1, action: 'magic',
    run: (s, a, X) => ({ d: X.t(`morts-vivants à 9 m : sauvegarde de Sagesse DD ${8 + X.md.wis + X.pb}`, `Undead within 30 feet: Wisdom save DC ${8 + X.md.wis + X.pb}`) }) },
  { id: 'divine-sense', en: 'Divine Sense', fr: 'Perception divine', page: 55, req: (s) => (classLevel(s, 'paladin') >= 3 ? 1 : 0), resource: 'channel-divinity-paladin', cost: 1, action: 'bonus',
    run: (s, a, X) => ({ d: X.t('10 minutes : tu sens célestes, fiélons et morts-vivants à 18 m', '10 minutes: you sense Celestials, Fiends and Undead within 60 feet') }) },
  { id: 'bardic-inspiration', en: 'Bardic Inspiration', fr: 'Inspiration bardique', page: 31, req: (s) => (classLevel(s, 'bard') >= 1 ? 1 : 0), resource: 'bardic-inspiration', cost: 1, action: 'bonus',
    run: (s, a, X) => ({ d: X.t(`une créature reçoit un d${classStats('bard', classLevel(s, 'bard')).inspirationDie}`, `a creature gains a d${classStats('bard', classLevel(s, 'bard')).inspirationDie}`) }) },
  { id: 'wild-shape', en: 'Wild Shape', fr: 'Forme sauvage', page: 42, req: (s) => (classLevel(s, 'druid') >= 2 ? 1 : 0), resource: 'wild-shape', cost: 1, action: 'bonus',
    run: (s, a, X) => {
      const lvl = classLevel(s, 'druid');
      // 2.4 (J3) : forme connue de la fiche (créature « wildshape ») ; sa carte (CA, vitesses, attaques) suit l'effet
      const known = a.creature ? (Array.isArray(s.creatures) ? s.creatures : []).find((c) => c && c.kind === 'wildshape' && c.id === a.creature) : null;
      if (a.creature && !known) X.fail(X.t('Forme inconnue : ajoute-la d’abord à tes formes connues.', 'Unknown form: add it to your known forms first.'), 'wild-form-unknown');
      const formEn = known ? creatureName(known, 'en') : a.form, formFr = known ? creatureName(known, 'fr') : a.form;
      X.tempHp(lvl); // « When you assume a Wild Shape form, you gain a number of Temporary Hit Points equal to your Druid level » (p. 43)
      // forme connue : « Wild Shape: Wolf (Forme sauvage : Loup) » plutôt que des parenthèses imbriquées
      X.addEffect({ feature: 'wild-shape', en: known ? `Wild Shape: ${formEn}` : `Wild Shape${formEn ? ` (${formEn})` : ''}`, fr: known ? `Forme sauvage : ${formFr}` : `Forme sauvage${formFr ? ` (${formFr})` : ''}`, rounds: 0, endsOnIncap: true, ...(known ? { creature: known.id } : {}) });
      const st = known ? X.t(` · ${formFr} : CA ${known.ac}`, ` · ${formEn}: AC ${known.ac}`) : '';
      return { d: X.t(`${lvl} PV temporaires · ${Math.floor(lvl / 2)} h au plus`, `${lvl} Temporary HP · up to ${Math.floor(lvl / 2)} hours`) + st };
    } },
  // Sorcellerie incarnée (ensorceleur 7, p. 66) : sans utilisation restante, 2 points de sorcellerie (sur demande : a.points)
  { id: 'innate-sorcery', en: 'Innate Sorcery', fr: 'Sorcellerie innée', page: 65, req: (s) => (classLevel(s, 'sorcerer') >= 1 ? 1 : 0), resource: 'innate-sorcery', cost: 1, action: 'bonus',
    alt: (s) => (classLevel(s, 'sorcerer') >= 7 ? { resource: 'sorcery-points', cost: 2, en: 'Sorcery Incarnate', fr: 'Sorcellerie incarnée', page: 66 } : null),
    run: (s, a, X) => { X.addEffect({ feature: 'innate-sorcery', en: 'Innate Sorcery', fr: 'Sorcellerie innée', rounds: 10 }); return { d: X.t('1 minute : DD des sorts d’ensorceleur +1, avantage à leurs attaques', '1 minute: Sorcerer spell save DC +1, Advantage on their attack rolls') }; } },
  { id: 'favored-enemy', en: 'Favored Enemy', fr: 'Ennemi juré', page: 58, req: (s) => (classLevel(s, 'ranger') >= 1 ? 1 : 0), resource: 'favored-enemy', cost: 1, action: 'bonus',
    run: (s, a, X) => { X.concentrate("Hunter's Mark"); return { d: X.t('Hunter’s Mark (Marque du chasseur) sans emplacement', "Hunter's Mark without a spell slot") }; } },
  { id: 'tireless', en: 'Tireless', fr: 'Infatigable', page: 59, req: (s) => (classLevel(s, 'ranger') >= 10 ? 1 : 0), resource: 'tireless', cost: 1, action: 'magic',
    run: (s, a, X) => { const r = X.roll(`1d8${X.md.wis ? (X.md.wis > 0 ? '+' : '') + X.md.wis : ''}`, a.given); const n = Math.max(1, r.total); X.tempHp(n); return { d: X.t(`${n} PV temporaires (${r.detail})`, `${n} Temporary HP (${r.detail})`) }; } },
  // ---------------- Espèces (p. 84-86)
  { id: 'adrenaline-rush', en: 'Adrenaline Rush', fr: 'Poussée d’adrénaline', page: 86, req: (s) => (getSpecies(s.species)?.id === 'orc' ? 1 : 0), resource: 'adrenaline-rush', cost: 1, action: 'bonus',
    run: (s, a, X) => { X.tempHp(X.pb); return { d: X.t(`Dash (Pointe) en action bonus · ${X.pb} PV temporaires`, `Dash as a Bonus Action · ${X.pb} Temporary HP`) }; } },
  { id: 'relentless-endurance', en: 'Relentless Endurance', fr: 'Acharnement', page: 86, req: (s) => (getSpecies(s.species)?.id === 'orc' ? 1 : 0), resource: 'relentless-endurance', cost: 1, action: 'free', trigger: 'zero-hp', whileIncap: true,
    run: (s, a, X) => X.relentless() },
  { id: 'breath-weapon', en: 'Breath Weapon', fr: 'Souffle', page: 84, req: (s) => (getSpecies(s.species)?.id === 'dragonborn' ? 1 : 0), resource: 'breath-weapon', cost: 1, action: 'free',
    run: (s, a, X) => { const lv = s.level || 1; const n = lv >= 17 ? 4 : lv >= 11 ? 3 : lv >= 5 ? 2 : 1; return { d: X.t(`à la place d’une attaque : sauvegarde de Dextérité DD ${8 + X.md.con + X.pb}, ${n}d10 dégâts (moitié si réussite)`, `replaces one attack: Dexterity save DC ${8 + X.md.con + X.pb}, ${n}d10 damage (half on a success)`) }; } },
  { id: 'large-form', en: 'Large Form', fr: 'Forme de géant', page: 86, req: (s) => (getSpecies(s.species)?.id === 'goliath' && (s.level || 1) >= 5 ? 1 : 0), resource: 'large-form', cost: 1, action: 'bonus',
    run: (s, a, X) => { X.addEffect({ feature: 'large-form', en: 'Large Form', fr: 'Forme de géant', rounds: 100 }); return { d: X.t('10 minutes : taille G, avantage aux tests de Force, vitesse +3 m', '10 minutes: Large, Advantage on Strength checks, Speed +10 ft') }; } },
];
// noms français : une seule source, la table VF 2024 de progression.js (FEATURE_FR, AideDD) — audit 2.0, N25
for (const f of FEATURES) {
  if (FEATURE_FR[f.en]) f.fr = FEATURE_FR[f.en];
  else if (f.id === 'deflect-redirect') f.fr = `${FEATURE_FR['Deflect Attacks']} : renvoi`;
}
const BY_ID = Object.fromEntries(FEATURES.map((f) => [f.id, f]));
/** Définition d'aptitude par identifiant. */
export const featureDef = (id) => BY_ID[id] || null;

/** Aptitudes disponibles sur la fiche (pour l'interface) : [{ id, en, fr, page, action, trigger, resource, cost, uses, available }]. */
export function featureList(s) {
  const out = [];
  for (const f of FEATURES) {
    if (!f.req(s)) continue;
    const r = f.resource ? s.resources?.[f.resource] : null;
    if (f.resource && !r) continue;
    const cost = typeof f.cost === 'function' ? f.cost({}) : f.cost || 0;
    const left = r ? r.max - r.used : null;
    // aptitude une fois par repos long sans ressource de classe (Rage persistante) : suivie dans sheet.featureUses
    const once = !f.resource && f.id === 'persistent-rage';
    const usedOnce = once && !!s.featureUses?.[f.id];
    // N28 (R2) : coût de remplacement (ex. Sorcellerie innée payée en points de sorcellerie) quand la ressource manque
    const alt = r && left < cost && f.alt ? f.alt(s) : null;
    const altR = alt ? s.resources?.[alt.resource] : null;
    const altOk = !!(altR && altR.max - altR.used >= alt.cost);
    out.push({ id: f.id, en: f.en, fr: f.fr, page: f.page, action: f.action, ...(f.trigger ? { trigger: f.trigger } : {}), resource: f.resource || null, cost,
      uses: r ? { value: left, max: r.max } : once ? { value: usedOnce ? 0 : 1, max: 1 } : null, available: once ? !usedOnce : !r || left >= cost || altOk,
      ...(altOk ? { alt: { resource: alt.resource, cost: alt.cost, en: alt.en, fr: alt.fr } } : {}) });
  }
  return out;
}

/** Propositions (messages avec offer) au jet d'initiative (SRD : Uncanny Metabolism p. 51, Persistent Rage p. 30, « you can »). */
export function initiativeOffers(s, K, ctx) {
  const out = [];
  const um = s.resources?.['uncanny-metabolism'];
  const focus = s.resources?.focus;
  if (classLevel(s, 'monk') >= 2 && um && um.used < um.max && ((focus && focus.used > 0) || s.hp.current < s.hp.max)) {
    out.push(K.M('info', ctx.t('Uncanny Metabolism (Métabolisme surnaturel) : récupérer tous tes points de Credo et des PV ?', 'Uncanny Metabolism: regain all your Focus Points and some Hit Points?'),
      'offer-uncanny-metabolism', null, { action: 'feature', args: { id: 'uncanny-metabolism', atInitiative: true } }));
  }
  // Rage persistante (barbare 15, p. 30) : « When you roll Initiative, you can regain all expended uses of Rage » (1/repos long)
  const rage = s.resources?.rage;
  if (classLevel(s, 'barbarian') >= 15 && rage && rage.used > 0 && !s.featureUses?.['persistent-rage']) {
    out.push(K.M('info', ctx.t('Rage persistante : récupérer toutes tes utilisations de Rage ?', 'Persistent Rage: regain all your expended uses of Rage?'),
      'offer-persistent-rage', null, { action: 'feature', args: { id: 'persistent-rage', atInitiative: true } }));
  }
  return out;
}
/**
 * Règles automatiques du jet d'initiative (sans choix dans le SRD) : Perfect Focus (moine 15, p. 52 : si Uncanny Metabolism
 * n'est pas utilisé, remonte à 4 points de Credo si tu en as 3 ou moins) ; Superior Inspiration (barde 18, p. 33 :
 * remonte à 2 utilisations d'Inspiration bardique). Renvoie les textes ajoutés au détail.
 */
export function initiativeRules(s, a, ctx) {
  const parts = [];
  const f = s.resources?.focus;
  if (classLevel(s, 'monk') >= 15 && f && !a.uncannyMetabolism && f.max - f.used <= 3) {
    const before = f.max - f.used, target = Math.min(4, f.max);
    if (before < target) { f.used = f.max - target; parts.push(ctx.t(`Perfect Focus : ${before} → ${target} points de Credo`, `Perfect Focus: ${before} → ${target} Focus Points`)); }
  }
  const bi = s.resources?.['bardic-inspiration'];
  if (classLevel(s, 'bard') >= 18 && bi && bi.max - bi.used < 2) {
    const before = bi.max - bi.used, target = Math.min(2, bi.max);
    bi.used = bi.max - target;
    parts.push(ctx.t(`Superior Inspiration : Inspiration bardique ${before} → ${target}`, `Superior Inspiration: Bardic Inspiration ${before} → ${target}`));
  }
  return parts;
}

/**
 * Action `feature` (K : outils de character.js). a : { id, given?: [valeurs des dés], focus?: false (version sans point),
 * n?/amount? (Imposition des mains), cure?, target?: 'self'|'other', mode?: 'heal'|'harm', atInitiative?, form? }.
 * Une ressource de la fiche sans définition d'aptitude est simplement dépensée (comme useResource).
 */
export function featureAction(K) {
  return function feature(s, a, ctx) {
    const { t } = ctx;
    const id = String(a.id ?? a.name ?? '').trim();
    const def = featureDef(id);
    if (!def) {
      if (!id) K.fail(t('Quelle aptitude ?', 'Which feature?'), 'feature-missing');
      return K.useResource(s, { id, n: a.n }, ctx);
    }
    if (!def.req(s)) K.fail(t(`${def.en} (${def.fr}) : cette fiche n’a pas cette aptitude.`, `${def.en}: this sheet doesn't have this feature.`), 'no-feature');
    // Incapacitated (p. 184) : « You can't take any action, Bonus Action, or Reaction » ; seules les aptitudes sans action
    // (Relentless Endurance, Uncanny Metabolism, Indomitable, Persistent Rage) restent possibles (audit 2.0, N6)
    if (incapacitated(s) && !def.whileIncap) K.fail(t(`${def.en} (${def.fr}) : impossible en étant Incapable d’agir (ni action, ni action bonus, ni réaction).`, `${def.en}: not while Incapacitated (no action, Bonus Action or Reaction).`), 'incapacitated');
    const md = K.mods(s), pb = profBonus(s.level);
    const msgs = [];
    let cost = typeof def.cost === 'function' ? def.cost(a) : def.cost || 0;
    let r = def.resource ? s.resources[def.resource] : null;
    if (def.resource && !r) K.fail(t(`${def.en} (${def.fr}) : ressource absente de la fiche.`, `${def.en}: resource missing from the sheet.`), 'no-feature');
    // coût de remplacement quand les utilisations sont épuisées (R2, N28) : seulement si le joueur le demande (a.points)
    const alt = r && cost > r.max - r.used && def.alt ? def.alt(s) : null;
    if (alt && s.resources[alt.resource]) {
      const ar = s.resources[alt.resource];
      if (!a.points) K.fail(t(`${def.en} (${def.fr}) : plus d’utilisation ; ${alt.en} (${alt.fr}) permet de dépenser ${alt.cost} points de sorcellerie (${ar.max - ar.used} restants, SRD p. ${alt.page}).`, `${def.en}: no uses left; ${alt.en} lets you spend ${alt.cost} Sorcery Points (${ar.max - ar.used} left, SRD p. ${alt.page}).`), 'resource-empty-alt');
      r = ar; cost = alt.cost;
    }
    if (r && cost > r.max - r.used) K.fail(t(`${def.en} (${def.fr}) : il faut ${cost} (${r.max - r.used} restant).`, `${def.en}: needs ${cost} (${r.max - r.used} left).`), 'resource-empty');
    if (def.action === 'bonus' && s.combat.active && s.combat.turn.bonus) msgs.push(K.M('warn', t('Action bonus déjà utilisée ce tour.', 'Bonus Action already used this turn.'), 'bonus-used'));
    if (def.action === 'reaction' && s.combat.active && s.combat.turn.reaction) msgs.push(K.M('warn', t('Réaction déjà utilisée ce round.', 'Reaction already used this round.'), 'reaction-used'));
    let gi = 0;
    const X = {
      t, M: K.M, fail: K.fail, md, pb,
      roll: (expr, given) => { const res = K.roll(expr, { dice: Array.isArray(given) ? given.slice(gi) : undefined, rng: ctx.rng, lang: ctx.lang }); gi += (expr.match(/\d*d\d+/g) || []).reduce((n, x) => n + (Number(x.split('d')[0]) || 1), 0); return res; },
      heal: (n) => { const before = s.hp.current; if (n > 0) K.heal(s, { amount: n, reason: t(def.fr, def.en) }, ctx).msgs.forEach((m) => msgs.push(m)); return s.hp.current - before; },
      tempHp: (n) => { const before = s.hp.temp; s.hp.temp = Math.max(before, n); if (n < before) msgs.push(K.M('info', t(`Déjà ${before} PV temporaires : on garde le plus grand.`, `Already ${before} Temporary Hit Points: you keep the higher amount.`), 'temp-keep-highest', { before })); return s.hp.temp - before; },
      // nom stocké « EN (FR) » comme les états (la fiche ne dépend pas de la langue de l'action) ; un seul effet par aptitude
      addEffect: (e) => { s.effects = (s.effects || []).filter((x) => x.feature !== e.feature); s.effects.push({ id: `fx-${e.feature}`, name: e.en === e.fr ? e.en : `${e.en} (${e.fr})`, nameEn: e.en, rounds: e.rounds || 0, note: '', feature: e.feature, ...(e.endsOnIncap ? { endsOnIncap: true } : {}), ...(e.endsOn ? { endsOn: e.endsOn } : {}), ...(e.creature ? { creature: e.creature } : {}) }); },
      regain: (rid, n) => { const x = s.resources[rid]; if (!x) return 0; const k = n === 'all' ? x.used : Math.min(x.used, n); x.used -= k; return k; },
      endConcentration: (why) => K.endConcentration(s, msgs, ctx, why),
      concentrate: (spell) => { if (s.concentration) msgs.push(K.M('info', t(`Fin de la concentration sur ${s.concentration.spell}.`, `Concentration on ${s.concentration.spell} ends.`), 'concentration-replaced')); s.concentration = { spell, since: ctx.now || new Date().toISOString() }; },
      removeCondition: (cid) => { s.conditions = s.conditions.filter((c) => c.id !== cid); },
      relentless: () => K.relentless(s, msgs, ctx),
      msg: (tt, m, code, params) => msgs.push(K.M(tt, m, code, params)),
    };
    const out = def.run(s, a, X) || {};
    if (r && cost) r.used += cost;
    if (s.combat.active && ['bonus', 'reaction'].includes(def.action)) s.combat.turn[def.action] = true;
    K.combatLog(s, `${def.en}${cost ? ` −${cost}` : ''}`);
    const name = ctx.lang === 'en' ? def.en : `${def.en} (${def.fr})`;
    const left = r ? ` · ${r.max - r.used}/${r.max}` : '';
    return { q: name, d: (out.d || '') + left, msgs: [...msgs, ...(out.msgs || [])], ...(out.data ? { data: out.data } : {}) };
  };
}
