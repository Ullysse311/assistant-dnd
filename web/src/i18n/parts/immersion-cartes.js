// 4.0 (chantier immersion-cartes) : vie des cartes (météo, heure, feux, eau, fumées). Mêmes clés en français et en
// anglais.
const fr = {
  // Réglages → Apparence (cet appareil)
  'vie.set.title': 'Vie des cartes',
  'vie.set.auto': 'Automatique',
  'vie.set.on': 'Toujours',
  'vie.set.off': 'Fixe',
  'vie.set.hint': 'Sur les cartes : la pluie, la neige et la brume du jour, la nuit qui tombe avec ses fenêtres et ses lanternes allumées, les feux qui vacillent, l’eau qui bouge et la fumée des cheminées. Automatique : animée si cet appareil tient le rythme. Fixe : rien ne bouge, la nuit et la météo restent dessinées. Toujours fixe avec les animations réduites, l’économie d’énergie, et arrêtée quand la carte n’est pas à l’écran.',
  'vie.set.slow': 'Cet appareil a paru trop lent : les cartes restent fixes. Choisis « Toujours » pour réessayer.',
  // Réglages du plateau (MJ, par carte)
  'vie.carte.meteo': 'Météo et heure du monde sur cette carte',
  'vie.carte.meteoHint': 'Pluie, brume, nuit, fenêtres et lanternes allumées suivent le temps de la campagne, dehors seulement (les pièces et les souterrains n’ont que leurs feux et leur eau). Décoche pour une carte hors du temps : rêve, souvenir, autre plan.',
};
const en = {
  // Settings → Appearance (this device)
  'vie.set.title': 'Living maps',
  'vie.set.auto': 'Automatic',
  'vie.set.on': 'Always',
  'vie.set.off': 'Still',
  'vie.set.hint': 'On maps: the day’s rain, snow and mist, night falling with lit windows and lanterns, flickering fires, moving water and chimney smoke. Automatic: animated if this device keeps up. Still: nothing moves, night and weather stay drawn. Always still with reduced motion or energy saving, and stopped when the map is off screen.',
  'vie.set.slow': 'This device seemed too slow: maps stay still. Choose “Always” to try again.',
  // Board settings (GM, per map)
  'vie.carte.meteo': 'World weather and time on this map',
  'vie.carte.meteoHint': 'Rain, mist, night, lit windows and lanterns follow the campaign’s time, outdoors only (rooms and dungeons keep just their fires and water). Untick for a map outside time: a dream, a memory, another plane.',
};
export default { fr, en };
