/* 4.0 (chantier finitions-c) : murs fins, fenêtres et portes fermées d'un plan arrêtent le jeton d'un joueur
   (_carte-board.js) ; outils Mur fin et Porte/fenêtre de l'éditeur au clavier (carte.js). */
const fr = {
  'fc.passage.barre': 'Un mur ou une porte fermée barre le passage.',
  'fc.bord': 'Bord visé au clavier',
  'fc.bord.n': 'Haut',
  'fc.bord.e': 'Droite',
  'fc.bord.s': 'Bas',
  'fc.bord.w': 'Gauche',
  'fc.bord.aide': 'Au clavier : flèches pour la case, Alt + flèche pour son bord, Entrée pour y poser (ou retirer).',
  'fc.bord.vise': '{bord} : bord de la case {cell}',
};
const en = {
  'fc.passage.barre': 'A wall or a closed door blocks the way.',
  'fc.bord': 'Edge aimed with the keyboard',
  'fc.bord.n': 'Top',
  'fc.bord.e': 'Right',
  'fc.bord.s': 'Bottom',
  'fc.bord.w': 'Left',
  'fc.bord.aide': 'With the keyboard: arrows pick the cell, Alt + arrow its edge, Enter places (or removes) there.',
  'fc.bord.vise': '{bord}: edge of cell {cell}',
};
export default { fr, en };
