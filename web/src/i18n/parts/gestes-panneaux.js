/* 3.0 (lot 3, chantier gestes-panneaux : UX5 gestes tactiles, UX17 panneau latéral et seconde fenêtre) : menu contextuel,
   tirer pour actualiser, glisser entre onglets et lignes (préfixe gp.*), panneau latéral (préfixe pn.*). Chaque clé donne
   [français, anglais] : les deux dictionnaires ont toujours les mêmes clés. Anglais 100 % anglais. */
const K = {
  // menu contextuel (appui long, clic droit, touche Menu, Maj+F10)
  'gp.menu.label': ['Actions', 'Actions'],
  'gp.menu.of': ['Actions : {name}', 'Actions: {name}'],
  'gp.menu.open': ['Ouvrir', 'Open'],
  'gp.menu.beside': ['Ouvrir à côté', 'Open beside'],
  'gp.menu.window': ['Ouvrir dans une autre fenêtre', 'Open in another window'],
  'gp.menu.copyLink': ['Copier le lien', 'Copy link'],
  // tirer pour actualiser
  'gp.pull.hint': ['Tire pour actualiser', 'Pull to refresh'],
  'gp.pull.release': ['Relâche pour actualiser', 'Release to refresh'],
  'gp.pull.loading': ['Actualisation…', 'Refreshing…'],
  'gp.pull.done': ['Écran actualisé.', 'Screen refreshed.'],
  'gp.pull.fail': ['Actualisation impossible : vérifie la connexion.', 'Could not refresh: check the connection.'],
  // lignes qui glissent (sac, notifications)
  'gp.sw.useOne': ['Utiliser 1', 'Use 1'],
  'gp.sw.read': ['Marquer lue', 'Mark as read'],
  'gp.sw.readDone': ['Notification marquée lue.', 'Notification marked as read.'],
  'gp.sw.readUndo': ['notification lue', 'notification read'],
  // menu d'une carte du wiki
  'gp.wiki.publish': ['Publier au groupe', 'Publish to the group'],
  // glisser entre onglets
  'gp.tabs.now': ['Onglet : {name}', 'Tab: {name}'],
  // panneau latéral
  'pn.label': ['Panneau latéral', 'Side panel'],
  'pn.tabs': ['Pages ouvertes à côté', 'Pages open beside'],
  'pn.frame': ['À côté : {name}', 'Beside: {name}'],
  'pn.opened': ['Ouvert à côté : {name}', 'Opened beside: {name}'],
  'pn.closed': ['Panneau latéral fermé.', 'Side panel closed.'],
  'pn.close': ['Fermer le panneau (Échap)', 'Close the panel (Esc)'],
  'pn.closeTab': ['Fermer {name}', 'Close {name}'],
  'pn.full': ['Ouvrir en grand', 'Open full size'],
  'pn.resize': ['Largeur du panneau', 'Panel width'],
  'pn.kind.entry': ['Page du wiki', 'Wiki page'],
  'pn.kind.character': ['Fiche de personnage', 'Character sheet'],
  'pn.kind.rule': ['Règle', 'Rule'],
  'pn.peekBeside': ['À côté', 'Beside'],
};
const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };
