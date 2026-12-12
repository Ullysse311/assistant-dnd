/* 4.0 premium (chantier premium-coquille) : coquille de la charte haut de gamme — barre latérale du PC (campagne,
   recherche, espaces, « À la table », carte « moi »), en-tête givré, barre du bas du téléphone.
   Chaque clé donne [français, anglais] : les deux dictionnaires ont toujours les mêmes clés. */
const K = {
  // ---- barre latérale (PC)
  'coq.side': ['Navigation de la campagne', 'Campaign navigation'],
  'coq.side.app': ['Navigation', 'Navigation'],
  'coq.find.long': ['Rechercher ou lancer une commande (Ctrl+K)', 'Search or run a command (Ctrl+K)'],
  'coq.live': ['En jeu', 'Live'],
  'coq.live.long': ['session en cours', 'session in progress'],
  'coq.table': ['À la table', 'At the table'],
  'coq.table.hp': ['{cur} / {max} PV', '{cur} / {max} HP'],
  'coq.table.more': ['et {n} de plus', 'and {n} more'],
  'coq.moi.sheet': ['Ouvrir la fiche de {name}', 'Open {name}’s sheet'],
  'coq.moi.none': ['Aucun personnage actif', 'No active character'],
};

const fr = {}, en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };
