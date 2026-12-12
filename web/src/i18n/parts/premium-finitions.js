/* 4.0 premium (chantier premium-finitions) : finitions de la charte haut de gamme sur l'ensemble assemblé — carte « moi »
   de la barre latérale en une ligne, type de campagne sous son nom, « À la table » avec classe et niveau, recherche dans
   le menu « … » du téléphone.
   Chaque clé donne [français, anglais] : les deux dictionnaires ont toujours les mêmes clés. */
const K = {
  // ---- carte « moi » (barre latérale du PC) : une ligne, comme le prototype
  'pf.moi.ligne': ['{cur} / {max} PV, CA {ac}', '{cur} / {max} HP, AC {ac}'],
  'pf.moi.ligneTemp': ['{cur} / {max} PV (+{temp}), CA {ac}', '{cur} / {max} HP (+{temp}), AC {ac}'],
  // ---- type de campagne, sous son nom (barre latérale du PC)
  'pf.camp.wm': ['West Marches', 'West Marches'],
  'pf.camp.classic': ['Campagne classique', 'Classic campaign'],
  'pf.camp.joueurs': ['Entre joueurs', 'Between players'],
  // ---- « À la table » : PV d'un personnage (infobulle et lecteur d'écran)
  'pf.table.pv': ['PV de {name} : {pv}', '{name}’s HP: {pv}'],
  // ---- menu « … » : la recherche (au téléphone, la loupe cède sa place à « Annuler » dans l'en-tête)
  'pf.menu.search': ['Rechercher ou lancer une commande', 'Search or run a command'],
};

const fr = {}, en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };
