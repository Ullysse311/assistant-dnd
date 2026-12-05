/* Versions de règles (shared/rulesets.js) : choix à la création de la campagne (Réglages → Administration) et dans
   les réglages de jeu du MJ (Réglages → Campagne). Mêmes clés en français et en anglais. */
const fr = {
  'rules.title': 'Version de règles',
  'rules.choose': 'Version de règles de la campagne',
  'rules.chooseHint': 'Le compendium « Règles », les monstres, les rencontres et le connecteur Claude suivent cette version. Le MJ peut la changer ensuite dans Réglages → Campagne.',
  'rules.changeHint': 'Le compendium « Règles », les monstres, les rencontres et le connecteur Claude suivent cette version. La fiche de personnage garde ses calculs automatiques des règles 2024.',
  'rules.changeQ': 'Passer la campagne en « {name} » ? Le compendium, les monstres et les rencontres changeront pour toute la table. Les fiches et les notes ne bougent pas.',
  'rules.changeOk': 'Changer de version',
  'rules.saved': 'Version de règles enregistrée.',
};
const en = {
  'rules.title': 'Rules version',
  'rules.choose': 'Campaign rules version',
  'rules.chooseHint': 'The Rules compendium, monsters, encounters and the Claude connector follow this version. The GM can change it later in Settings → Campaign.',
  'rules.changeHint': 'The Rules compendium, monsters, encounters and the Claude connector follow this version. Character sheets keep their automatic 2024 rules calculations.',
  'rules.changeQ': 'Switch the campaign to “{name}”? The compendium, monsters and encounters will change for the whole table. Sheets and notes stay as they are.',
  'rules.changeOk': 'Change version',
  'rules.saved': 'Rules version saved.',
};
export default { fr, en };
