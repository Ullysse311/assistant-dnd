/* 3.0 (chantier palette-annuler, lot 3 : UX1 palette de commandes, UX6 annuler partout et corbeille unique, UX15 mode
   « une main ») : préfixes undo.*, trash.*, pal.*, pouce.*. Chaque clé donne [français, anglais] : les deux
   dictionnaires ont toujours les mêmes clés. Anglais 100 % anglais (aucun mot français). Vocabulaire : docs/GLOSSAIRE.md. */
const K = {
  // ---- UX6 : rétablir (refaire)
  'undo.redo': ['Rétablir', 'Redo'],
  'undo.redoLabel': ['Rétablir : {label}', 'Redo: {label}'],
  'undo.redone': ['Rétabli : {label}', 'Redone: {label}'],
  'undo.redoNone': ['Rien à rétablir', 'Nothing to redo'],
  'soiree.combat.undoNext': ['fin du tour de {name}', 'end of {name}’s turn'],
  'plateau.undo.move': ['déplacement de {name}', 'moving {name}'],
  'plateau.undo.add': { one: ['jeton posé', 'token placed'], other: ['{n} jetons posés', '{n} tokens placed'] },
  'plateau.undo.edit': ['jeton {name}', 'token {name}'],
  'plateau.undo.remove': ['retrait de {name}', 'removing {name}'],
  'plateau.undo.tpl': ['gabarit partagé', 'sharing a template'],
  'plateau.undo.tplDel': ['retrait d’un gabarit', 'removing a template'],
  'plateau.undo.clear': ['plateau vidé', 'clearing the board'],
  'wiki.stash.undoQty': ['quantité de {name}', '{name} quantity'],
  'wiki.stash.undoDel': ['retrait de {name}', 'removing {name}'],
  'reg.undo.edit': ['modification de « {title} »', 'editing “{title}”'],
  'ns.undo.line': ['correction d’une ligne', 'correcting a line'],
  'ns.undo.sum': ['correction du résumé', 'correcting the summary'],
  'soiree.feed.undoAdd': ['ajout d’une ligne', 'adding a line'],
  'wiki.verb.restored': ['{who} a restauré « {title} »', '{who} restored “{title}”'],

  // ---- UX6 : corbeille unique
  'trash.menu': ['Corbeille', 'Trash'],
  'trash.title': ['Corbeille', 'Trash'],
  'trash.intro': ['Ce que tu as supprimé, et ce que le MJ a masqué parmi tes publications. Tout reste ici 30 jours : restaure-le d’un geste.', 'What you deleted, and any of your posts the GM hid. Everything stays here for 30 days: restore it in one tap.'],
  'trash.introGm': ['Ce que tu as supprimé, et ce qui était montré au groupe puis supprimé (par son auteur ou un MJ). Tout reste ici 30 jours.', 'What you deleted, and what was shown to the group and then deleted (by its author or a GM). Everything stays here for 30 days.'],
  'trash.keep': ['Gardé {n} jours, puis supprimé pour de bon.', 'Kept for {n} days, then deleted for good.'],
  'trash.mine': ['À toi', 'Yours'],
  'trash.group': ['Montré au groupe', 'Shown to the group'],
  'trash.byOwner': ['de {name}', 'by {name}'],
  'trash.hiddenBy': ['masqué par {name}', 'hidden by {name}'],
  'trash.left': ['encore {n} jours', '{n} days left'],
  'trash.lastDay': ['dernier jour', 'last day'],
  'trash.restoreOne': ['Restaurer « {title} »', 'Restore “{title}”'],
  'trash.restored': ['Restauré : {title}', 'Restored: {title}'],
  'trash.emptyEx': ['Par exemple : une note supprimée par erreur revient d’ici.', 'For example: a note deleted by mistake comes back from here.'],
  'trash.emptyMine': ['Vider ma corbeille', 'Empty my trash'],
  'trash.emptyQ': ['Supprimer pour de bon tout ce qui est à toi dans la corbeille ? C’est irréversible.', 'Delete everything of yours in the trash for good? This cannot be undone.'],
  'trash.seeAll': ['Toute la corbeille de la campagne', 'The whole campaign trash'],
  'trash.emptied': ['Corbeille vidée ({n}).', 'Trash emptied ({n}).'],
};
const fr = {};
const en = {};
// une clé au pluriel s'écrit { one: [fr, en], other: [fr, en] }
const pick = (v, i) => (Array.isArray(v) ? v[i] : Object.fromEntries(Object.entries(v).map(([f, x]) => [f, x[i]])));
for (const [k, v] of Object.entries(K)) { fr[k] = pick(v, 0); en[k] = pick(v, 1); }
export default { fr, en };
