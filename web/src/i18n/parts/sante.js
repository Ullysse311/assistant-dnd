/* Bilan de santé du serveur (Réglages → Administration). Les textes des points viennent du serveur, déjà dans la
   langue du compte ; ici seulement le cadre. Mêmes clés en français et en anglais. */
const fr = {
  'sante.title': 'Santé du serveur',
  'sante.hint': 'Le même bilan que « admin.sh doctor » sur le serveur : chaque point dit quoi faire s’il y a lieu.',
  'sante.check': 'Vérifier',
  'sante.recheck': 'Vérifier à nouveau',
  'sante.checking': 'Vérification…',
  'sante.at': 'Vérifié à {when}',
  'sante.level.ok': 'bon',
  'sante.level.warn': 'à regarder',
  'sante.level.error': 'à corriger',
  'sante.fix': 'Marche à suivre :',
  'sante.sumOk': 'Tout va bien',
  'sante.sumWarn': { one: '{n} point à regarder', other: '{n} points à regarder' },
  'sante.sumErr': { one: '{n} problème à corriger', other: '{n} problèmes à corriger' },
};
const en = {
  'sante.title': 'Server health',
  'sante.hint': 'The same check as "admin.sh doctor" on the server: each item says what to do if needed.',
  'sante.check': 'Check',
  'sante.recheck': 'Check again',
  'sante.checking': 'Checking…',
  'sante.at': 'Checked at {when}',
  'sante.level.ok': 'good',
  'sante.level.warn': 'to look at',
  'sante.level.error': 'to fix',
  'sante.fix': 'What to do:',
  'sante.sumOk': 'All good',
  'sante.sumWarn': { one: '{n} item to look at', other: '{n} items to look at' },
  'sante.sumErr': { one: '{n} problem to fix', other: '{n} problems to fix' },
};
export default { fr, en };
