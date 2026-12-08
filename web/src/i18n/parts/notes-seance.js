/* Notes de séance modifiables (2.11, _notes-seance.js) : corriger le résumé d'une soirée passée et les lignes de son fil,
   dans la Chronologie, « Précédemment… » et le fil de la soirée en cours. Mêmes clés en français et en anglais. */
const fr = {
  'ns.sum.edit': 'Corriger le résumé',
  'ns.sum.label': 'Résumé de « {title} »',
  'ns.sum.hint': 'Tout le groupe voit le résumé corrigé : Chronologie, Livre de campagne, « Précédemment… ». L’ancien texte reste dans l’historique de la session, avec qui l’a changé.',
  'ns.sum.history': 'Voir l’historique',
  'ns.sum.saved': 'Résumé corrigé.',
  'ns.line.edit': 'Corriger la ligne',
  'ns.line.label': 'Ligne du fil',
  'ns.line.empty': 'Une ligne ne peut pas être vide : pour l’enlever, supprime-la.',
  'ns.line.saved': 'Ligne corrigée.',
  'ns.edited': 'modifiée',
  'ns.conflict': 'Quelqu’un l’a modifiée pendant que tu écrivais. « Enregistrer » remplace sa version par la tienne (la sienne reste dans l’historique) ; « Annuler » garde la sienne.',
  'ns.gone': 'Cette note n’existe plus ou ne t’est plus accessible.',
};
const en = {
  'ns.sum.edit': 'Correct the summary',
  'ns.sum.label': 'Summary of “{title}”',
  'ns.sum.hint': 'The whole group sees the corrected summary: Timeline, Campaign book, “Previously…”. The old text stays in the session’s history, with who changed it.',
  'ns.sum.history': 'See the history',
  'ns.sum.saved': 'Summary corrected.',
  'ns.line.edit': 'Correct this line',
  'ns.line.label': 'Feed line',
  'ns.line.empty': 'A line can’t be empty: to remove it, delete it.',
  'ns.line.saved': 'Line corrected.',
  'ns.edited': 'edited',
  'ns.conflict': 'Someone changed it while you were writing. “Save” replaces their version with yours (theirs stays in the history); “Cancel” keeps theirs.',
  'ns.gone': 'This note no longer exists or you can no longer see it.',
};
export default { fr, en };
