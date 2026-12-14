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
};
const en = {
  'bf.recap.none': 'No recap published yet. A player publishes it at the end of a session.',
  'bf.recap.unpublished': 'No player has published this session’s recap yet.',
  'bf.recap.hint': 'Every player sees this draft, worked out as the group would see it, and can remove a line or publish it. Guests only read it once it is published.',
  'bf.recap.hintPub': 'Guests read the published version. Removing or restoring a line also updates the journal, for the whole table.',
  'bf.recap.published': 'Recap published to the journal. The whole table has been notified.',
  'bf.recap.moHint': 'Remove what you like, then publish it to the journal for the whole table.',
};
export default { fr, en };
