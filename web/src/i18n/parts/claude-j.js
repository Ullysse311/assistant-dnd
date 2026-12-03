// Chantier J « Claude » (2.0) : R23, commande inconnue dans la barre → Claude propose une commande (appliquée seulement
// après confirmation). Mêmes clés en français et en anglais. Espaces insécables (\u00a0) dans les guillemets et avant « : ».
const fr = {
  'cmdia.ask': 'Demander à Claude',
  'cmdia.title': 'Claude propose une commande',
  'cmdia.typed': 'Tu as tapé\u00a0: «\u00a0{text}\u00a0»',
  'cmdia.wait': 'Claude cherche la bonne commande…',
  'cmdia.proposal': 'Commande proposée\u00a0:',
  'cmdia.confirm': 'Rien n’est appliqué tant que tu n’as pas touché «\u00a0Appliquer\u00a0». Tu pourras aussi l’annuler ensuite.',
  'cmdia.none': 'Claude n’a pas trouvé de commande qui convienne.',
  'cmdia.error': 'Claude n’a pas pu répondre.',
  'cmdia.note': 'Garder en note',
  'cmdia.apply': 'Appliquer',
};
const en = {
  'cmdia.ask': 'Ask Claude',
  'cmdia.title': 'Claude suggests a command',
  'cmdia.typed': 'You typed: “{text}”',
  'cmdia.wait': 'Claude is looking for the right command…',
  'cmdia.proposal': 'Suggested command:',
  'cmdia.confirm': 'Nothing happens until you tap “Apply”. You can still undo it afterwards.',
  'cmdia.none': 'Claude found no command that fits.',
  'cmdia.error': 'Claude couldn’t answer.',
  'cmdia.note': 'Keep as a note',
  'cmdia.apply': 'Apply',
};

export default { fr, en };
