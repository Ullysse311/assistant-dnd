/* 3.0 (chantier hubs-mises-en-page, lot 3 : UX2 hubs de navigation, UX3 mises en page du PC, UX4 tablette et paysage).
   Chaque clé donne [français, anglais] : les deux dictionnaires ont toujours les mêmes clés. Vocabulaire : docs/GLOSSAIRE.md. */
const P = (one, other) => ({ one, other });
const K = {
  // ---- hubs (UX2)
  'hub.all': ['Tout', 'All'],
  'hub.intro.compagnie': ['Tout ce que la compagnie sait, rubrique par rubrique. Épingle les quatre que tu ouvres le plus : elles restent dans les onglets.', 'Everything the company knows, section by section. Pin the four you open most: they stay in the tabs.'],
  'hub.intro.mj': ['Tes outils de MJ, rubrique par rubrique. Épingle les quatre que tu ouvres le plus : ils restent dans les onglets.', 'Your GM tools, section by section. Pin the four you open most: they stay in the tabs.'],
  'hub.pins': ['Onglets épinglés : {n} sur {max}', 'Pinned tabs: {n} of {max}'],
  'hub.pin': ['Épingler « {name} » dans les onglets', 'Pin “{name}” to the tabs'],
  'hub.unpin': ['Retirer « {name} » des onglets', 'Remove “{name}” from the tabs'],
  'hub.pinned': ['« {name} » est dans les onglets', '“{name}” is in the tabs'],
  'hub.unpinned': ['« {name} » n’est plus dans les onglets (toujours ici, dans « Tout »)', '“{name}” is no longer in the tabs (still here, under “All”)'],
  'hub.pinFull': ['Quatre onglets au plus : retire d’abord une épingle.', 'Four tabs at most: unpin one first.'],
  'hub.pinReset': ['Revenir aux quatre premiers', 'Back to the first four'],
  'hub.undo.pin': ['Épingles des onglets', 'Pinned tabs'],
  'hub.count': [P('{n} élément', '{n} éléments'), P('{n} item', '{n} items')],
  'hub.fresh': [P('{n} nouveau', '{n} nouveaux'), P('{n} new', '{n} new')],
  'hub.freshLong': [P('{n} nouveauté depuis ta dernière visite', '{n} nouveautés depuis ta dernière visite'), P('{n} new item since your last visit', '{n} new items since your last visit')],
  'hub.resume': ['Reprendre', 'Pick up'],
  'hub.resumeHint': ['Le dernier écran que tu as ouvert ici', 'The last screen you opened here'],
  'hub.d.wiki': ['PNJ, lieux, factions, objets, créatures et indices', 'NPCs, places, factions, items, creatures and clues'],
  'hub.d.activite': ['Ce qui a bougé depuis ta dernière visite', 'What changed since your last visit'],
  'hub.d.quetes': ['Quêtes ouvertes et en cours', 'Open and active quests'],
  'hub.d.chronologie': ['Sessions et événements, dans l’ordre', 'Sessions and events, in order'],
  'hub.d.butin': ['Butin, réserves et dettes du groupe', 'Party loot, stashes and debts'],
  'hub.d.suivants': ['Compagnons, montures et suivants', 'Companions, mounts and followers'],
  'hub.d.rumeurs': ['Rumeurs et théories à démêler', 'Rumors and theories to untangle'],
  'hub.d.citations': ['Le mur des répliques cultes', 'The wall of legendary lines'],
  'hub.d.bilan': ['Les bilans des sessions passées', 'Recaps of past sessions'],
  'hub.d.relations': ['Qui connaît qui, et comment', 'Who knows whom, and how'],
  'hub.d.documents': ['Lettres, cartes et documents révélés', 'Revealed letters, maps and handouts'],
  'hub.d.boite': ['Questions au MJ et réponses', 'Questions to the GM and answers'],
  'hub.d.trophees': ['Panthéon, succès et armoiries', 'Hall of heroes, achievements and coats of arms'],
  'hub.d.livre': ['La campagne en livre à imprimer', 'The campaign as a printable book'],
  'hub.d.ecran-mj': ['Tout sur un écran pendant la session', 'Everything on one screen during the session'],
  'hub.d.ambiance': ['Musique et sons de la table', 'Music and sounds for the table'],
  'hub.d.preparation': ['Notes et liste de la prochaine session', 'Notes and checklist for the next session'],
  'hub.d.scenes': ['Plans de session, scène par scène', 'Session plans, scene by scene'],
  'hub.d.rencontres': ['Rencontres prêtes à lancer', 'Encounters ready to run'],
  'hub.d.generateurs': ['Noms, trésors, rencontres au hasard', 'Names, treasure, random encounters'],
  // ---- fil d'Ariane et récents (UX2)
  'nav.crumbs': ['Fil d’Ariane', 'Breadcrumb'],
  'nav.recents': ['Récents', 'Recent'],
};

const fr = {};
const en = {};
for (const [k, [f, e]] of Object.entries(K)) { fr[k] = f; en[k] = e; }
export default { fr, en };
