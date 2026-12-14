// 4.2 (bilan-fiche) : bilan de session dans une campagne tenue par les joueurs ; bottes d'arme (Weapon Mastery)
// modifiables sur la fiche ; encart « À vérifier » de la fiche. Mêmes clés en français et en anglais.
const fr = {
  // 1. bilan de session entre joueurs
  'bf.recap.none': 'Aucun bilan publié pour l’instant. Un joueur le publie en fin de session.',
  'bf.recap.unpublished': 'Aucun joueur n’a encore publié le bilan de cette session.',
  'bf.recap.hint': 'Chaque joueur voit ce brouillon, calculé comme le groupe le verrait, et peut retirer une ligne ou le publier. Les invités ne le lisent qu’une fois publié.',
  'bf.recap.hintPub': 'Les invités lisent la version publiée. Retirer ou remettre une ligne met aussi le journal à jour, pour toute la table.',
  'bf.recap.published': 'Bilan publié dans le journal. Toute la table est prévenue.',
  'bf.recap.moHint': 'Retire ce que tu veux, puis publie-le dans le journal pour toute la table.',

  // 2. bottes d'arme (Weapon Mastery) : section d'édition de la fiche
  'bf.wm.intro': 'Coche les types d’armes dont tu utilises la botte : sa propriété s’applique à tes attaques avec ces armes.',
  'bf.wm.ruleOne': '{classes} : après un repos long, tu peux changer un de ces choix.',
  'bf.wm.ruleAll': '{classes} : après un repos long, tu peux changer les armes choisies.',
  'bf.wm.ruleTable': 'L’écran n’impose pas le nombre de changements : c’est la table qui juge.',
  'bf.wm.count': { one: '{n} sur {m} choisie', other: '{n} sur {m} choisies' },
  'bf.wm.over': { one: 'une de plus que permis', other: '{n} de plus que permis' },
  'bf.wm.changes': { one: '{n} choix changé', other: '{n} choix changés' },
  'bf.wm.tooMany': 'd’ordinaire, un seul après un repos long',
  'bf.wm.extra': 'hors liste',
  'bf.wm.extraTitle': 'Autres choix notés sur la fiche',
  'bf.wm.none': 'Aucune classe de ce personnage ne donne de bottes d’arme.',
  'bf.wm.noneChosen': 'aucune notée',
  'bf.wm.choose': 'Choisir',
  'bf.wm.change': 'Changer',
  'bf.wm.restToast': 'Repos long : tu peux changer tes bottes d’arme.',
  // 3. encart « À vérifier » de la fiche (propriétaire seulement)
  'bf.av.title': 'À vérifier',
  'bf.av.intro': 'Ce qui semble ne pas coller avec les règles. Rien ne change sans toi.',
  'bf.av.speed': 'Vitesse de base (saisie : {saisie}, espèce : {espece})',
  'bf.av.speedHint': 'Les bonus (aptitudes, objets, MJ) s’ajoutent d’eux-mêmes à la base.',
  'bf.av.masteries': { one: '{n} botte d’arme à choisir ({have} sur {total})', other: '{n} bottes d’arme à choisir ({have} sur {total})' },
  'bf.av.languages': 'Langues : {have} sur {min} au moins',
  'bf.av.languagesHint': 'Au départ, le Commun et deux autres langues.',
  'bf.av.fix': 'Corriger',
  'bf.av.fixLong': 'Corriger : {what}',
};
const en = {
  'bf.recap.none': 'No recap published yet. A player publishes it at the end of a session.',
  'bf.recap.unpublished': 'No player has published this session’s recap yet.',
  'bf.recap.hint': 'Every player sees this draft, worked out as the group would see it, and can remove a line or publish it. Guests only read it once it is published.',
  'bf.recap.hintPub': 'Guests read the published version. Removing or restoring a line also updates the journal, for the whole table.',
  'bf.recap.published': 'Recap published to the journal. The whole table has been notified.',
  'bf.recap.moHint': 'Remove what you like, then publish it to the journal for the whole table.',

  // 2. Weapon Mastery: sheet edit section
  'bf.wm.intro': 'Tick the kinds of weapons whose mastery you use: its property applies to your attacks with those weapons.',
  'bf.wm.ruleOne': '{classes}: after a Long Rest, you can change one of these choices.',
  'bf.wm.ruleAll': '{classes}: after a Long Rest, you can change the kinds of weapons you chose.',
  'bf.wm.ruleTable': 'This screen does not limit how many you change: your table decides.',
  'bf.wm.count': { one: '{n} of {m} chosen', other: '{n} of {m} chosen' },
  'bf.wm.over': { one: 'one more than allowed', other: '{n} more than allowed' },
  'bf.wm.changes': { one: '{n} choice changed', other: '{n} choices changed' },
  'bf.wm.tooMany': 'usually only one after a Long Rest',
  'bf.wm.extra': 'not on the list',
  'bf.wm.extraTitle': 'Other choices noted on the sheet',
  'bf.wm.none': 'None of this character’s classes gives Weapon Mastery.',
  'bf.wm.noneChosen': 'none noted',
  'bf.wm.choose': 'Choose',
  'bf.wm.change': 'Change',
  'bf.wm.restToast': 'Long Rest: you can change your Weapon Mastery choices.',
  // 3. "To check" box on the sheet (owner only)
  'bf.av.title': 'To check',
  'bf.av.intro': 'What looks out of line with the rules. Nothing changes without you.',
  'bf.av.speed': 'Base speed (entered: {saisie}, species: {espece})',
  'bf.av.speedHint': 'Bonuses (features, items, GM) are added to the base on their own.',
  'bf.av.masteries': { one: '{n} Weapon Mastery choice to make ({have} of {total})', other: '{n} Weapon Mastery choices to make ({have} of {total})' },
  'bf.av.languages': 'Languages: {have} of at least {min}',
  'bf.av.languagesHint': 'At the start, Common plus two other languages.',
  'bf.av.fix': 'Fix',
  'bf.av.fixLong': 'Fix: {what}',
};
export default { fr, en };
