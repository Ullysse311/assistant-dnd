// 4.0.2 (chantier niveau-5) : montée de niveau sans accroc : bonus qui suivent le bonus de maîtrise ou le niveau, PV des
// bonus « par niveau » à la montée, bottes d'arme qui manquaient. Mêmes clés en français et en anglais.
const fr = {
  'n5.bon.perLevel': 'par niveau',
  'n5.bon.perLevelNow': 'par niveau (soit {n})',
  'n5.bon.perPb': '× bonus de maîtrise',
  'n5.bon.perPbNow': '× bonus de maîtrise (soit {n})',
  'n5.b.scale': 'Calcul de la valeur',
  'n5.b.scale.fixed': 'Valeur fixe',
  'n5.b.scale.level': '× niveau du personnage',
  'n5.b.scale.pb': '× bonus de maîtrise',
  'n5.b.scaleHint': 'Un bonus qui suit le niveau se met à jour tout seul : 1 × bonus de maîtrise vaut +2 au niveau 1 et +3 au niveau 5 ; 2 × niveau vaut +10 au niveau 5.',
  'n5.lvl.hpBonus': '+{n} PV de plus grâce à tes bonus qui suivent le niveau ({from}), quelle que soit la méthode.',
  'n5.lvl.masteriesMissing': {
    one: 'Ta fiche n’a que {have} bottes d’arme sur {total} : choisis aussi celle qui manque.',
    other: 'Ta fiche n’a que {have} bottes d’arme sur {total} : choisis aussi les {n} qui manquent.',
  },
};
const en = {
  'n5.bon.perLevel': 'per level',
  'n5.bon.perLevelNow': 'per level ({n} now)',
  'n5.bon.perPb': '× Proficiency Bonus',
  'n5.bon.perPbNow': '× Proficiency Bonus ({n} now)',
  'n5.b.scale': 'Value scaling',
  'n5.b.scale.fixed': 'Fixed value',
  'n5.b.scale.level': '× character level',
  'n5.b.scale.pb': '× Proficiency Bonus',
  'n5.b.scaleHint': 'A bonus that follows your level updates itself: 1 × Proficiency Bonus is +2 at level 1 and +3 at level 5; 2 × level is +10 at level 5.',
  'n5.lvl.hpBonus': '+{n} more HP from your bonuses that follow your level ({from}), whatever the method.',
  'n5.lvl.masteriesMissing': {
    one: 'Your sheet only has {have} of {total} Weapon Mastery weapons: also choose the missing one.',
    other: 'Your sheet only has {have} of {total} Weapon Mastery weapons: also choose the {n} missing ones.',
  },
};
export default { fr, en };
