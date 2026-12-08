// 3.1 (lot 6, chantier monde-atlas) : lumière et météo du monde (VP12), fond animé (VP19), monde qui avance entre les
// sessions (MJ4), atlas à plusieurs niveaux (MJ5), documents à révéler par morceaux (MJ10). Mêmes clés en français et
// en anglais.
const fr = {
  // ---- VP12 : météo choisie par le MJ (Temps qui passe)
  'monde.tm.choose': 'Choisir le temps',
  'monde.tm.chooseIntro': 'Le temps du jour, choisi plutôt que tiré. La pluie, la neige ou la brume se voient sur l’accueil de chacun et sur l’écran de table.',
  'monde.tm.sky': 'Ciel',
  'monde.tm.precip': 'Précipitations',
  'monde.tm.precipNone': 'aucune',
  'monde.tm.wind': 'Vent',
  'monde.tm.temp': 'Température',
  'monde.tm.undo': 'Temps du jour choisi',
  'monde.tm.chosen': 'Temps du jour : {w}.',
  // ---- VP12, VP19 : réglages de l'appareil (Réglages → Apparence)
  'monde.set.light': 'Lumière du monde',
  'monde.set.lightOn': 'Teinter l’interface selon l’heure de jeu',
  'monde.set.lightHint': 'Aube rosée, crépuscule ambré, nuit bleutée : une teinte très légère des fonds, qui suit l’heure réglée par le MJ. Le contraste ne change pas.',
  'monde.set.fond': 'Fond animé',
  'monde.set.fond.auto': 'Automatique',
  'monde.set.fond.on': 'Activé',
  'monde.set.fond.off': 'Coupé',
  'monde.set.fondHint': 'Sur l’accueil : poussière dans un rayon de lumière, braises, aurore, brume ou ciel étoilé selon ton thème, et la météo du jour. Automatique : seulement si cet appareil tient la cadence. Coupé avec les animations réduites et quand l’onglet est caché.',
  'monde.set.fondSlow': 'Cet appareil a paru trop lent : le fond reste fixe. Choisis « Activé » pour réessayer.',
};
const en = {
  'monde.tm.choose': 'Choose the weather',
  'monde.tm.chooseIntro': 'Today’s weather, chosen rather than rolled. Rain, snow or mist shows on everyone’s home screen and on the table screen.',
  'monde.tm.sky': 'Sky',
  'monde.tm.precip': 'Precipitation',
  'monde.tm.precipNone': 'none',
  'monde.tm.wind': 'Wind',
  'monde.tm.temp': 'Temperature',
  'monde.tm.undo': 'Today’s weather chosen',
  'monde.tm.chosen': 'Today’s weather: {w}.',
  'monde.set.light': 'World light',
  'monde.set.lightOn': 'Tint the interface with the in-game hour',
  'monde.set.lightHint': 'Rosy dawn, amber dusk, bluish night: a very light tint of the backgrounds that follows the hour set by the GM. Contrast does not change.',
  'monde.set.fond': 'Animated background',
  'monde.set.fond.auto': 'Automatic',
  'monde.set.fond.on': 'On',
  'monde.set.fond.off': 'Off',
  'monde.set.fondHint': 'On the home screen: dust in a sunbeam, embers, aurora, mist or a starry sky depending on your theme, and today’s weather. Automatic: only if this device keeps up. Off with reduced animations and when the tab is hidden.',
  'monde.set.fondSlow': 'This device seemed too slow: the background stays still. Choose “On” to try again.',
};
export default { fr, en };
