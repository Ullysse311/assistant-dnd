// 3.1 (lot 5, chantier fiche-sac-sorts) : portraits, cadres et blasons (VP3), fiche « parchemin vivant » (VP9), sac
// visuel et silhouette d'équipement (JO1), sorts en cartes (JO2). Mêmes clés en français et en anglais ; les termes de
// jeu (concentration, rituel, harmonisation, CA, emplacements…) passent par term()/termText() dans les vues.
const fr = {
  // VP3 — portrait : recadrage et gravure
  'fss.pt.title': 'Portrait',
  'fss.pt.zone': 'Cadrage de la photo',
  'fss.pt.zoneHint': 'Fais glisser la photo pour la centrer ; au clavier : flèches pour déplacer, + et − pour zoomer.',
  'fss.pt.zoom': 'Zoom',
  'fss.pt.style': 'Gravure',
  'fss.pt.style.none': 'Photo',
  'fss.pt.style.sepia': 'Sépia',
  'fss.pt.style.encre': 'Encre',
  'fss.pt.styleHint': 'Un filtre d’affichage : la photo d’origine est gardée telle quelle.',
  'fss.pt.preview': 'Aperçu',
  'fss.pt.save': 'Enregistrer',
  'fss.pt.other': 'Autre photo…',
  'fss.pt.drawn': 'Revenir au portrait dessiné',
  'fss.pt.drawnDone': 'Portrait dessiné rétabli.',
  'fss.pt.drawnHint': 'Sans photo, ton portrait est dessiné d’après ton espèce et ta classe, à ta couleur.',
  'fss.pt.reset': 'Recentrer',
  'fss.pt.frame': 'Cadre {metal} (niveau {n})',
  'fss.pt.metal.bronze': 'de bronze',
  'fss.pt.metal.argent': 'd’argent',
  'fss.pt.metal.or': 'd’or',
  'fss.pt.metal.enlumine': 'enluminé',
  // VP9 — fiche « parchemin vivant »
  'fss.h.lvl': 'Niv. {n}',
};
const en = {
  'fss.pt.title': 'Portrait',
  'fss.pt.zone': 'Photo framing',
  'fss.pt.zoneHint': 'Drag the photo to center it; with the keyboard: arrows to move, + and − to zoom.',
  'fss.pt.zoom': 'Zoom',
  'fss.pt.style': 'Engraving',
  'fss.pt.style.none': 'Photo',
  'fss.pt.style.sepia': 'Sepia',
  'fss.pt.style.encre': 'Ink',
  'fss.pt.styleHint': 'A display filter: the original photo is kept as it is.',
  'fss.pt.preview': 'Preview',
  'fss.pt.save': 'Save',
  'fss.pt.other': 'Another photo…',
  'fss.pt.drawn': 'Back to the drawn portrait',
  'fss.pt.drawnDone': 'Drawn portrait restored.',
  'fss.pt.drawnHint': 'Without a photo, your portrait is drawn from your species and class, in your colour.',
  'fss.pt.reset': 'Re-center',
  'fss.pt.frame': '{metal} frame (level {n})',
  'fss.pt.metal.bronze': 'Bronze',
  'fss.pt.metal.argent': 'Silver',
  'fss.pt.metal.or': 'Gold',
  'fss.pt.metal.enlumine': 'Illuminated',
  'fss.h.lvl': 'Lvl {n}',
};
export default { fr, en };
